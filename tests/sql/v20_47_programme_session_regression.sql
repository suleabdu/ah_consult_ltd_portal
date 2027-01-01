-- V20.47: the programme name, the session of a result, and job history. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-000020470' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.says(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.as(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id('a', n)::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id('a', n), 'role', 'authenticated')::text, true) $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2047.test' from generate_series(1, 3) n;
delete from public.staff where id in (select pg_temp.id('a', n) from generate_series(1, 3) n);
insert into public.staff(id, email, full_name, role, status) values (pg_temp.id('a', 1), 'u1@v2047.test', 'Ann Admin', 'administrator', 'approved'), (pg_temp.id('a', 2), 'u2@v2047.test', 'Rita Registrar', 'registrar', 'approved');
-- Far from any real date, so that no other calendar answers.
insert into public.intakes(id, label, year, month, opens_at, closes_at) values (pg_temp.id('b', 1), 'V2047 October', 2071, 10, '2071-08-01', '2071-09-01'), (pg_temp.id('b', 2), 'V2047 March', 2072, 3, '2072-01-01', '2072-02-01'), (pg_temp.id('b', 3), 'V2047 May', 2073, 5, '2073-01-01', '2073-02-01');
select set_config('ahct.calendar_publish', 'on', true);
insert into public.academic_calendars(id, title, session_label, starts_on, ends_on, status, intake_id) values
  (pg_temp.id('c', 1), 'General', '2071/2072', '2071-10-30', '2071-12-31', 'published', null), (pg_temp.id('c', 2), 'Draft', 'Not this', '2072-01-01', '2072-12-31', 'draft', null),
  (pg_temp.id('c', 3), 'Own', 'Special Session 2073', '2073-09-01', '2073-12-31', 'published', pg_temp.id('b', 3)), (pg_temp.id('c', 4), 'General 2073', '2073 general', '2073-01-01', '2073-12-31', 'archived', null);
-- A calendar always starts as a draft.
update public.academic_calendars set status = case id when pg_temp.id('c', 4) then 'archived' else 'published' end where id in (pg_temp.id('c', 1), pg_temp.id('c', 3), pg_temp.id('c', 4));
insert into r select 'a calendar that covers the month of the intake gives the session', public.calendar_session(pg_temp.id('b', 1)) = '2071/2072';
insert into r select 'a draft calendar is not used; the academic year starts in September', public.calendar_session(pg_temp.id('b', 2)) = '2071/2072' and public.calendar_session(null, '2072-09-01') = '2072/2073' and public.calendar_session(null, '2072-08-31') = '2071/2072';
insert into r select 'the calendar of the intake comes first, and "Session" is not said twice', public.calendar_session(pg_temp.id('b', 3)) = 'Special 2073';
insert into r select 'an archived calendar still names its days', public.calendar_session(null, '2073-02-02') = '2073 general';
insert into r select 'a student without results has the session of the intake now', public.application_session(pg_temp.id('d', 1)) like '% Session';
select pg_temp.as(2);
insert into r select 'only an administrator changes the programme name', pg_temp.says($$select public.admin_set_programme_name('Other name')$$) like '%administrator account is required%';
select pg_temp.as(1);
insert into r select 'a name of the wrong length, or with code in it, is refused', pg_temp.says($$select public.admin_set_programme_name(' A ')$$) like '%3 to 60%' and pg_temp.says($$select public.admin_set_programme_name('<b>Name</b>')$$) like '%3 to 60%';
create temp table was on commit drop as select revision from public.institution_document_identity where id;
insert into r select 'the name is saved without extra spaces', public.admin_set_programme_name('  AH  Design Training ') = 'AH Design Training';
insert into r select 'issued results are drawn again, once', (select revision from public.institution_document_identity where id) = (select revision + 1 from was) and public.admin_set_programme_name('AH Design Training') is not null and (select revision from public.institution_document_identity where id) = (select revision + 1 from was);
insert into r select 'slips and the public pages have it', public.portal_exam_slip_identity()->>'programme_name' = 'AH Design Training' and (select value->>'programme' from public.site_settings where key = 'branding') = 'AH Design Training';
update public.site_settings set value = '{"org":"X","programme":"Old name"}' where key = 'branding';
insert into r select 'saving the website name keeps it', (select value from public.site_settings where key = 'branding') = '{"org":"X","programme":"AH Design Training"}'::jsonb;
insert into r select 'the change is in the activity log', exists (select 1 from public.audit_log where actor = pg_temp.id('a', 1) and action = 'programme_name_changed' and note like '% → AH Design Training');
insert into r select 'Settings shows the name and the session now', x->'identity'->>'programme_name' = 'AH Design Training' and x->>'session' like '% Session' from public.document_design_settings() x;
insert into r select 'job history is cleared by the system only', public.job_history_trim() >= 0 and not bool_or(has_function_privilege(w, f, 'execute')) from unnest(array['anon', 'authenticated']) w, unnest(array['public.job_history_trim()', 'public.calendar_session(uuid,date)', 'public.application_session(uuid,text[])', 'public.site_settings_keep_programme()']) f;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
rollback;
