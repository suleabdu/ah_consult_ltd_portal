-- tests/sql/security_posture.sql : fails (raises) if the database drifts from the intended security model.
-- Run after all migrations (SQL Editor, or: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/sql/security_posture.sql).
--
-- It reports EVERY problem it finds in one message (not just the first). A finding is not automatically a bug in this
-- project: on an older or customised database it can point at an object that existed before these migrations. Never
-- ignore a finding. Inspect it with tests/sql/inspect_public_functions.sql, then either fix/drop the object or, after
-- a deliberate review, add its name to the matching allow-list below.
do $$
declare
  -- Reviewed, intentionally public SECURITY DEFINER functions (each must return aggregates only, never rows):
  allowed_anon_functions text[] := array['public_impact_stats', 'public_homepage_metrics']
    -- Public Careers pages (published vacancies only, validated and rate limited inside each function):
    || array['recruitment_featured_vacancies', 'recruitment_public_vacancies', 'recruitment_public_vacancy']
    -- Returns only whether AI Suggest is switched on (two booleans):
    || array['ai_suggest_status']
    -- The published academic calendar for the website (published calendar, public periods only; staff-only periods need a staff role):
    || array['academic_calendar_published']
    -- The published application questions (wording and choices only; no drafts, staff names or answers):
    || array['application_form_get']
    -- Yes or no for the outside watch: are the checks running, does anything urgent need attention:
    || array['system_watch_status']
    -- Checks the code printed on a result or document. The code is unguessable and the reply shortens the name:
    || array['verify_document_code'];
  -- Reviewed, intentionally public read-only tables (row-level security still applies):
  allowed_anon_tables    text[] := array['courses', 'intakes', 'packages', 'site_settings', 'gallery_items', 'public_pages'];
  problems text[] := '{}';
  v text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v is not null then problems := problems || ('Tables without row level security: ' || v); end if;

  select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  if v is not null then problems := problems || ('SECURITY DEFINER functions without a pinned search_path: ' || v); end if;

  select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute') and not (p.proname = any (allowed_anon_functions));
  if v is not null then
    problems := problems || ('SECURITY DEFINER functions callable by anon (they run with elevated rights, so anyone on the internet can call them): ' || v
      || '. Inspect with tests/sql/inspect_public_functions.sql. If a function returns only aggregate numbers and you still need it, add its name to allowed_anon_functions above; '
      || 'if nothing uses it any more, drop it or run: revoke execute on function <name> from anon, public;');
  end if;

  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('anon', c.oid, 'insert,update,delete,truncate');
  if v is not null then problems := problems || ('anon can WRITE to tables: ' || v); end if;

  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('anon', c.oid, 'select') and not (c.relname = any (allowed_anon_tables));
  if v is not null then problems := problems || ('anon can read non-public tables: ' || v || '. Fix with: revoke all on <table> from anon;'); end if;

  select string_agg(tablename || '.' || policyname, ', ' order by tablename) into v from pg_policies
   where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and (qual = 'true' or with_check = 'true');
  if v is not null then problems := problems || ('Unconditional write policies: ' || v); end if;

  -- Draft media must never acquire an anonymous/public retrieval path. Published site
  -- assets remain a separate, deliberately public legacy delivery bucket.
  if not exists (select 1 from storage.buckets where id = 'media-drafts' and public = false) then
    problems := problems || 'media-drafts bucket is missing or publicly readable';
  end if;
  select string_agg(policyname, ', ' order by policyname) into v from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'media_draft_%'
     and 'anon' = any(roles);
  if v is not null then problems := problems || ('Anonymous policies exist on private media drafts: ' || v); end if;

  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'site_settings' and policyname = 'ss_public_read'
       and 'anon' = any(roles)
       and qual like '%branding%' and qual like '%theme%' and qual like '%images%'
       and qual like '%location%' and qual like '%gallery%'
  ) then
    problems := problems || 'Anonymous site_settings read policy is missing its explicit public-key allow-list';
  end if;
  if exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'site_settings' and policyname = 'ss_write'
       and ('anon' = any(roles) or 'public' = any(roles))
  ) then
    problems := problems || 'site_settings write policy is exposed to anon/public instead of authenticated administrators only';
  end if;

  if array_length(problems, 1) is not null then
    raise exception E'Security posture check found % problem(s):\n  - %', array_length(problems, 1), array_to_string(problems, E'\n  - ');
  end if;
  raise notice 'security posture OK';
end $$;
