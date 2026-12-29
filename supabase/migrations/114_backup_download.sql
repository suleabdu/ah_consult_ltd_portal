-- V20.29: an administrator can download a complete backup, and a weekly email reminds the people chosen to do it.
-- A backup is taken in one step, so every table is from the same moment. The copy waits here for the browser to collect
-- it, is removed when the download is finished, and is never kept longer than an hour.
alter table public.backup_runs add column if not exists source text not null default 'computer' check (source in ('computer','download'));
alter table public.backup_runs add column if not exists made_by text;

create table if not exists public.backup_exports(
  id uuid primary key default gen_random_uuid(), actor uuid not null, actor_name text, made_at timestamptz not null default now(),
  tables int not null default 0, files int not null default 0, finished_at timestamptz);
create unlogged table if not exists public.backup_chunks(
  export uuid not null references public.backup_exports(id) on delete cascade, n int not null, tbl text not null, rows int not null, sha text not null, data text not null, primary key (export, n));
create table if not exists public.backup_schedule(
  id boolean primary key default true check (id), enabled boolean not null default false, emails text[] not null default '{}', weekday int not null default 1 check (weekday between 1 and 7),
  site text, last_sent date, updated_at timestamptz not null default now());
insert into public.backup_schedule(id) values (true) on conflict do nothing;
alter table public.backup_exports enable row level security; alter table public.backup_chunks enable row level security; alter table public.backup_schedule enable row level security;
revoke all on public.backup_exports, public.backup_chunks, public.backup_schedule from public, anon, authenticated;

-- True for an administrator who typed their password for a backup less than an hour ago and has not finished it.
create or replace function public.backup_open()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_admin(), false) and exists (select 1 from public.backup_exports where actor = auth.uid() and finished_at is null and made_at > now() - interval '1 hour')
$$;
revoke all on function public.backup_open() from public, anon;
grant execute on function public.backup_open() to authenticated;
drop policy if exists backup_read_files on storage.objects;
create policy backup_read_files on storage.objects for select to authenticated using ((select public.backup_open()));

create or replace function public.backup_begin()
returns jsonb language plpgsql security definer set search_path = public, pg_temp set statement_timeout = '120s' as $$
declare me uuid := auth.uid(); run uuid; t record; c int := 0; k int; v text; seqs jsonb; backup_files jsonb;
  -- Never included: the copy itself, staff sign-up codes, and keys of outside services.
  skip constant text[] := array['backup_chunks', 'backup_exports', 'access_codes'];
  secret constant text[] := array['secrets_enc', 'access_token_enc', 'app_secret_enc', 'verify_token_enc', 'key_secret_id'];
  account constant text[] := array['id', 'instance_id', 'aud', 'role', 'email', 'email_confirmed_at', 'phone', 'phone_confirmed_at', 'raw_app_meta_data', 'raw_user_meta_data', 'is_super_admin', 'created_at', 'updated_at', 'last_sign_in_at', 'banned_until', 'is_sso_user', 'is_anonymous', 'deleted_at'];
begin
  if me is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Only an administrator can download a backup.'; end if;
  if not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) x
     where x->>'method' = 'password' and (x->>'timestamp') ~ '^\d{1,12}$' and to_timestamp((x->>'timestamp')::bigint) > now() - interval '10 minutes')
    then raise exception using errcode = '42501', message = 'Enter your password again to download a backup.'; end if;
  if exists (select 1 from auth.mfa_factors where user_id = me and status = 'verified') and auth.jwt()->>'aal' is distinct from 'aal2'
    then raise exception using errcode = '42501', message = 'Enter the code from your authenticator app.'; end if;
  perform pg_advisory_xact_lock(hashtext('backup_begin'));
  -- A backup this person did not finish, and anything older than an hour, gives way.
  delete from public.backup_chunks b using public.backup_exports e where e.id = b.export and (e.actor = me or e.finished_at is not null or e.made_at < now() - interval '1 hour');
  update public.backup_exports set finished_at = now() where actor = me and finished_at is null;
  if exists (select 1 from public.backup_chunks) then raise exception using errcode = '55006', message = 'Another administrator is downloading a backup. Try again in a few minutes.'; end if;
  insert into public.backup_exports(actor, actor_name) values (me, public.staff_name_or()) returning id into run;

  for t in select n.nspname s, r.relname r, format('%I.%I', n.nspname, r.relname) f from pg_class r join pg_namespace n on n.oid = r.relnamespace
      where r.relkind = 'r' and ((n.nspname = 'public' and not r.relname = any (skip)) or (n.nspname = 'auth' and r.relname in ('users', 'identities'))) order by (n.nspname = 'auth') desc, 2 desc, 1 loop
    execute format($q$insert into public.backup_chunks(export, n, tbl, rows, sha, data)
      select $1, $2 + row_number() over (order by g), $3, k, encode(sha256(convert_to(d, 'UTF8')), 'hex'), d from (
        select g, count(*) k, string_agg(j, E'\n' order by i) d from (
          select j, i, sum(length(j)::bigint) over (order by i) / 1000000 g from (
            select %s j, row_number() over () i from %s x) a) b group by g) z$q$,
      case when t.f = 'auth.users' then '(select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(x)) where key = any ($4))::text' else '(to_jsonb(x) - $4)::text' end, t.f)
      using run, c, t.s || '.' || t.r, case when t.f = 'auth.users' then account else secret end;
    get diagnostics k = row_count; c := c + k;
  end loop;

  select coalesce(jsonb_object_agg(sequencename, last_value), '{}') into seqs from pg_sequences where schemaname = 'public' and last_value is not null;
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'name', name, 'size', coalesce(metadata->>'size', '0')::bigint, 'type', metadata->>'mimetype') order by bucket_id, name), '[]') into backup_files
    from storage.objects where name not like '%.emptyFolderPlaceholder';
  begin execute 'select max(version) from supabase_migrations.schema_migrations' into v; exception when undefined_table or invalid_schema_name or insufficient_privilege then v := null; end;
  select count(distinct tbl) into k from public.backup_chunks where export = run;
  update public.backup_exports set tables = k, files = jsonb_array_length(backup_files) where id = run;
  insert into public.audit_log(actor, actor_name, action, target, note) values (me, public.staff_name_or(), 'backup_started', k || ' tables, ' || jsonb_array_length(backup_files) || ' files', 'A complete copy of the records was prepared for download');
  return jsonb_build_object('id', run, 'made_at', now(), 'by', public.staff_name_or(), 'version', v, 'sequences', seqs, 'files', backup_files,
    'chunks', (select jsonb_agg(jsonb_build_object('n', n, 'table', tbl, 'rows', rows, 'sha', sha) order by n) from public.backup_chunks where export = run));
end $$;
revoke all on function public.backup_begin() from public, anon;
grant execute on function public.backup_begin() to authenticated;

create or replace function public.backup_chunk(p_id uuid, p_n int)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare d text;
begin
  if public.backup_open() is not true then raise exception using errcode = '42501', message = 'This backup is no longer open. Start again.'; end if;
  select data into d from public.backup_chunks c join public.backup_exports e on e.id = c.export where c.export = p_id and c.n = p_n and e.actor = auth.uid() and e.finished_at is null;
  if d is null then raise exception using errcode = 'P0002', message = 'This part of the backup is no longer there. Start again.'; end if;
  return d;
end $$;
revoke all on function public.backup_chunk(uuid, int) from public, anon;
grant execute on function public.backup_chunk(uuid, int) to authenticated;

-- The browser calls this after it has opened the finished file again and compared it.
create or replace function public.backup_finish(p_id uuid, p_files int, p_bytes bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.backup_exports;
begin
  if public.backup_open() is not true then raise exception using errcode = '42501', message = 'This backup is no longer open. Start again.'; end if;
  select * into e from public.backup_exports where id = p_id and actor = auth.uid() and finished_at is null for update;
  if e.id is null or p_files is null or p_files < 0 or p_files > e.files or coalesce(p_bytes, 0) <= 0 then raise exception using errcode = '22023', message = 'This backup could not be recorded.'; end if;
  update public.backup_exports set finished_at = now() where id = p_id; delete from public.backup_chunks where export = p_id;
  insert into public.backup_runs(tables, files, bytes, source, made_by) values (e.tables, p_files, p_bytes, 'download', public.staff_name_or());
  update public.system_alerts set resolved_at = now() where key = 'backup_missing' and resolved_at is null;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'backup_downloaded', e.tables || ' tables, ' || p_files || ' files',
    case when p_files < e.files then (e.files - p_files) || ' uploaded file(s) could not be read and are not in it' else 'Checked and complete' end);
end $$;
revoke all on function public.backup_finish(uuid, int, bigint) from public, anon;
grant execute on function public.backup_finish(uuid, int, bigint) to authenticated;

-- ---------- the weekly reminder ----------
-- The start of the most recent chosen day, in Nigerian time.
create or replace function public.backup_due_since(p_weekday int, p_now timestamptz default now())
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select ((d - ((extract(isodow from d)::int - p_weekday + 7) % 7))::timestamp) at time zone 'Africa/Lagos' from (select (p_now at time zone 'Africa/Lagos')::date d) x
$$;
revoke all on function public.backup_due_since(int, timestamptz) from public, anon, authenticated;
create or replace function public.backup_is_due()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select enabled and not exists (select 1 from public.backup_runs where source = 'download' and made_at >= public.backup_due_since(weekday)) from public.backup_schedule where id), false)
$$;
revoke all on function public.backup_is_due() from public, anon, authenticated;

create or replace function public.backup_schedule_get()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Super administrator access required'; end if;
  return (select jsonb_build_object('enabled', s.enabled, 'emails', to_jsonb(s.emails), 'weekday', s.weekday, 'due', public.backup_is_due(),
    'sender_works', exists (select 1 from public.communication_outbox where channel = 'email' and status = 'sent'),
    'not_admins', (select coalesce(jsonb_agg(m), '[]') from unnest(s.emails) m where not exists (select 1 from public.staff where lower(email) = m and role = 'administrator' and status = 'approved')),
    'last', (select jsonb_build_object('made_at', made_at, 'by', made_by, 'files', files, 'bytes', bytes) from public.backup_runs where source = 'download' order by made_at desc limit 1)) from public.backup_schedule s where id);
end $$;
revoke all on function public.backup_schedule_get() from public, anon;
grant execute on function public.backup_schedule_get() to authenticated;

create or replace function public.backup_schedule_set(p_enabled boolean, p_emails text[], p_weekday int, p_site text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare list text[];
begin
  if auth.uid() is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Super administrator access required'; end if;
  select coalesce(array_agg(distinct m order by m), '{}') into list from (select lower(trim(x)) m from unnest(p_emails) x) y where m <> '';
  if exists (select 1 from unnest(list) m where m !~ '^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$' or length(m) > 200) then raise exception using errcode = '22023', message = 'One of the email addresses is not correct.'; end if;
  if cardinality(list) > 5 then raise exception using errcode = '22023', message = 'Use at most 5 email addresses.'; end if;
  if p_enabled and cardinality(list) = 0 then raise exception using errcode = '22023', message = 'Add at least one email address.'; end if;
  if p_weekday is null or p_weekday not between 1 and 7 then raise exception using errcode = '22023', message = 'Choose a day.'; end if;
  if coalesce(p_site, '') !~ '^(https://[a-z0-9.-]+|http://(localhost|127\.0\.0\.1))(:\d{1,5})?$' then raise exception using errcode = '22023', message = 'The website address is not correct.'; end if;
  update public.backup_schedule set enabled = coalesce(p_enabled, false), emails = list, weekday = p_weekday, site = p_site, updated_at = now() where id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'backup_reminder_changed', case when p_enabled then 'Weekly, on day ' || p_weekday else 'Off' end, cardinality(list) || ' address(es)');
  return public.backup_schedule_get();
end $$;
revoke all on function public.backup_schedule_set(boolean, text[], int, text) from public, anon;
grant execute on function public.backup_schedule_set(boolean, text[], int, text) to authenticated;

-- Every hour: clear copies nobody collected; from 8 in the morning on the chosen day, write the reminder once.
create or replace function public.backup_hourly(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.backup_schedule; here timestamp := p_now at time zone 'Africa/Lagos'; saved timestamptz; n int;
begin
  delete from public.backup_chunks b using public.backup_exports e where e.id = b.export and (e.finished_at is not null or e.made_at < now() - interval '1 hour');
  delete from public.backup_exports where made_at < now() - interval '1 year';
  select * into s from public.backup_schedule where id for update;
  if s.enabled is not true or extract(isodow from here) <> s.weekday or here::time < '08:00' or s.last_sent = here::date then return 0; end if;
  select max(made_at) into saved from public.backup_runs where source = 'download';
  update public.communication_outbox set status = 'cancelled', last_error = 'Replaced by a newer reminder' where channel = 'email' and status in ('queued', 'failed') and metadata->>'source' = 'backup_reminder';
  insert into public.communication_outbox(channel, recipient, subject, message, metadata) select 'email', m, 'Download this week''s backup',
    'It is time to save this week''s copy of the Student Hub records.' || E'\n\n' || case when saved is null then 'No backup has been downloaded yet.' else 'The last backup was downloaded on ' || to_char(saved at time zone 'Africa/Lagos', 'FMDD Mon YYYY') || '.' end ||
    E'\n\n' || 'Press the button, sign in with your administrator account and press Download backup. Keep the file somewhere safe. This email contains no student information, and the link works only for administrators.',
    jsonb_build_object('source', 'backup_reminder', 'action_url', s.site || '/admin-dashboard#backups', 'action_label', 'Download this week''s backup') from unnest(s.emails) m;
  get diagnostics n = row_count; update public.backup_schedule set last_sent = here::date where id; return n;
end $$;
revoke all on function public.backup_hourly(timestamptz) from public, anon, authenticated, service_role;
do $$ begin perform cron.schedule('backup-hourly', '7 * * * *', 'select public.backup_hourly()'); exception when others then raise notice 'pg_cron is not available'; end $$;

-- ---------- System health ----------
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
-- With the weekly reminder on, a week between backups is normal.
select pg_temp.patch('public.system_alert_scan()', $a$oldest < now() - interval '3 days' then$a$, $b$oldest < now() - (case when (select enabled from public.backup_schedule where id) then interval '8 days' else interval '3 days' end) then$b$);
select pg_temp.patch('public.system_alert_scan()', $a$case when oldest < now() - interval '7 days' then 'urgent'$a$, $b$case when oldest < now() - case when (select enabled from public.backup_schedule where id) then interval '14 days' else interval '7 days' end then 'urgent'$b$);
select pg_temp.patch('public.system_alert_scan()', 'Turn on the computer that makes the daily backup and check its backup log.', 'Press Download backup in Settings, Backups, or turn on the computer that makes the daily backup and check its backup log.');
select pg_temp.patch('public.system_alerts_list()', $a$return jsonb_build_object('last_scan',$a$, $b$return jsonb_build_object('backup_due', public.is_admin() and public.backup_is_due(), 'last_scan',$b$);
