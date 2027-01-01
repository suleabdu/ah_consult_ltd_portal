-- V20.47: the training programme has a name an administrator can change, a result says which session it belongs to, and old job history is cleared every day.

-- The name of the training programme. It stands beside the letterhead details, and is copied to the public website settings for the dashboards and the Student Hub.
alter table public.institution_document_identity add column if not exists programme_name text not null default 'AH CAD Training Programs';
alter table public.institution_document_identity drop constraint if exists institution_document_identity_programme_name_check;
alter table public.institution_document_identity add constraint institution_document_identity_programme_name_check check (char_length(btrim(programme_name)) between 3 and 60);

-- Saving the website name or logo never puts an older programme name back.
create or replace function public.site_settings_keep_programme() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.key = 'branding' and jsonb_typeof(new.value) = 'object' then
    new.value := new.value || jsonb_build_object('programme', (select programme_name from public.institution_document_identity where id));
  end if;
  return new;
end $$;
revoke all on function public.site_settings_keep_programme() from public, anon, authenticated;
drop trigger if exists site_settings_programme on public.site_settings;
create trigger site_settings_programme before insert or update on public.site_settings for each row execute function public.site_settings_keep_programme();

create or replace function public.admin_set_programme_name(p_name text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare n text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); was text;
begin
  if not exists (select 1 from public.staff where id = auth.uid() and role = 'administrator' and status = 'approved') then raise exception using errcode = '42501', message = 'An approved administrator account is required.'; end if;
  if char_length(n) not between 3 and 60 or n ~ '[<>]' then raise exception 'Enter a programme name of 3 to 60 characters.'; end if;
  select programme_name into was from public.institution_document_identity where id for update;
  if was is distinct from n then
    -- A new revision: results and transcripts already issued are drawn again with the new name.
    update public.institution_document_identity set programme_name = n, revision = revision + 1, updated_at = now() where id;
    insert into public.site_settings(key, value, updated_by) values ('branding', '{}'::jsonb, auth.uid())
      on conflict (key) do update set value = public.site_settings.value, updated_at = now(), updated_by = excluded.updated_by;
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'programme_name_changed', 'settings', was || ' → ' || n);
  end if;
  return n;
end $$;
revoke all on function public.admin_set_programme_name(text) from public, anon;
grant execute on function public.admin_set_programme_name(text) to authenticated;

-- The session of an intake, or of a day, as written in the academic calendar. A draft calendar is not used.
-- First the calendar made for that intake, then a general one that covers its month; without either, the academic year that starts in September.
create or replace function public.calendar_session(p_intake uuid, p_on date default null) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  with at as (
    select coalesce((select make_date(year::int, month::int, 1) from public.intakes where id = p_intake), p_on, (now() at time zone 'Africa/Lagos')::date) as d, exists (select 1 from public.intakes where id = p_intake) as whole
  ), span as (select d, case when whole then (d + interval '1 month - 1 day')::date else d end as e from at)
  select coalesce(
    (select nullif(btrim(regexp_replace(c.session_label, '\s*\msession\M\s*', ' ', 'gi')), '') from public.academic_calendars c, span s
      where c.status in ('published', 'archived') and (c.intake_id = p_intake or (c.intake_id is null and c.starts_on <= s.e and c.ends_on >= s.d))
      order by (c.intake_id is not null) desc, (c.status = 'published') desc, c.starts_on, c.id limit 1),
    (select case when extract(month from d) >= 9 then extract(year from d)::int || '/' || (extract(year from d)::int + 1) else (extract(year from d)::int - 1) || '/' || extract(year from d)::int end from span))
$$;
revoke all on function public.calendar_session(uuid, date) from public, anon, authenticated;

-- "2026/2027 Session", or "2026/2027 and 2027/2028 Sessions" when the courses on the result belong to more than one.
create or replace function public.application_session(p_application uuid, p_courses text[] default null) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  with held as (
    select distinct public.calendar_session(public.result_intake(r.application_id, r.course_code)) as s from public.exam_results r
    where r.application_id = p_application and case when p_courses is null then r.published_at is not null and r.grading_model <> 'needs_review' and not exists (select 1 from public.application_courses ac where ac.application_id = r.application_id and ac.course_code = r.course_code and ac.deferred) else r.course_code = any(p_courses) end
  ), named as (
    select array_agg(s order by s) as l from (select s from held union all select public.calendar_session((select intake_id from public.applications where id = p_application)) where not exists (select 1 from held)) x
  )
  select case cardinality(l) when 1 then l[1] || ' Session' else array_to_string(l[1:cardinality(l) - 1], ', ') || ' and ' || l[cardinality(l)] || ' Sessions' end from named
$$;
revoke all on function public.application_session(uuid, text[]) from public, anon, authenticated;
grant execute on function public.application_session(uuid, text[]) to service_role;

create or replace function pg_temp.patch142(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch142('public.portal_exam_slip_identity()', $a$'organisation_name', organisation_name,$a$, $b$'organisation_name', organisation_name, 'programme_name', programme_name,$b$);
select pg_temp.patch142('public.my_full_result()', $a$'reference', 'AHR-'$a$, $b$'session', public.application_session(a.id), 'reference', 'AHR-'$b$);
select pg_temp.patch142('public.portal_exam_results(text,text)', $a$e.title, e.course_code, co.name course_name,$a$,
  $b$e.title, e.course_code, public.calendar_session(null, (coalesce(a.submitted_at, e.results_published_at, now()) at time zone 'Africa/Lagos')::date) || ' Session' "session", co.name course_name,$b$);
select pg_temp.patch142('public.verify_document_code(text)', $a$'reference', c, 'name', nm,$a$,
  $b$'programme', case when rows is not null then (select programme_name from public.institution_document_identity where id) end, 'session', case when rows is not null then public.application_session(a.id) end, 'reference', c, 'name', nm,$b$);
-- Settings shows the session new results will carry today.
select pg_temp.patch142('public.document_design_settings()', $a$return jsonb_build_object($a$, $b$return jsonb_build_object('session', public.calendar_session(null) || ' Session',$b$);

-- The record of scheduled jobs (one line for every run) is kept for 30 days.
create or replace function public.job_history_trim() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := 0;
begin
  if to_regclass('cron.job_run_details') is null then return 0; end if;
  execute $q$delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '30 days'$q$;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.job_history_trim() from public, anon, authenticated;
do $$ begin perform cron.schedule('job-history-trim', '20 2 * * *', 'select public.job_history_trim()'); exception when others then raise notice 'pg_cron is not available'; end $$;
select public.job_history_trim();
