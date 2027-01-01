-- V20.46: access rules that ask once for a question, and a health check that reads recent runs only. Rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
grant all on r to authenticated, anon;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00020460' || p || lpad(n::text, 3, '0'))::uuid $$;
grant usage on schema public to authenticated;
insert into r select 'no access rule asks again for every row', count(*) = 0 from pg_policies where schemaname = 'public' and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(?<!SELECT )(auth\.uid|can_read|can_write|is_admin|staff_role|portal_exam_staff|portal_exam_coordinator)\(';
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2046.test' from generate_series(1, 4) n;
delete from public.staff where id in (select pg_temp.id('a', n) from generate_series(1, 4) n);
insert into public.staff(id, email, full_name, role, status) values (pg_temp.id('a', 1), 'u1@v2046.test', 'Rita Registrar', 'registrar', 'approved'), (pg_temp.id('a', 2), 'u2@v2046.test', 'Waiting Registrar', 'registrar', 'pending');
insert into public.intakes(id, label, year, month) values (pg_temp.id('b', 1), 'V2046 intake', 2046, 1);
insert into public.applications(id, user_id, status, intake_id) values (pg_temp.id('c', 3), pg_temp.id('a', 3), 'draft', pg_temp.id('b', 1)), (pg_temp.id('c', 4), pg_temp.id('a', 4), 'draft', pg_temp.id('b', 1));
create function pg_temp.sees(n int) returns text language plpgsql as $$ declare out text; begin
  perform set_config('request.jwt.claim.sub', pg_temp.id('a', n)::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id('a', n), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select string_agg(right(id::text, 1), ',' order by id) into out from public.applications where intake_id = pg_temp.id('b', 1);
  reset role; return coalesce(out, ''); end $$;
insert into r select 'an approved registrar sees every application', pg_temp.sees(1) = '3,4';
insert into r select 'staff waiting for approval see none', pg_temp.sees(2) = '';
insert into r select 'each applicant sees only their own', pg_temp.sees(3) = '3' and pg_temp.sees(4) = '4';
insert into r select 'the lookups that grow have an index', count(*) = 11 from pg_indexes where schemaname = 'public' and indexname in ('applications_intake_idx', 'application_courses_course_idx', 'course_additions_application_idx', 'deferments_application_idx', 'exam_results_course_idx', 'portal_exam_candidates_application_idx', 'student_documents_application_idx', 'submissions_application_idx', 'assignments_lecturer_idx', 'lectures_lecturer_idx', 'exams_lecturer_idx');
select public.system_alert_scan();
insert into r select 'the health check reads recent runs only and still runs', pg_get_functiondef('public.system_alert_scan()'::regprocedure) like '%select max(runid) - 3000 from cron.job_run_details%' and (select last_scan = now() from public.system_monitor where id);
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
rollback;
