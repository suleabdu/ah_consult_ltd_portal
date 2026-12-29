-- V20.22: results are approved and published only by the coordinator or an exam officer; an administrator can add marks and assignments (110). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000022' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.res() returns public.exam_results language sql security definer as $$ select * from public.exam_results where application_id = pg_temp.id('c', 1) and course_code = 'V2022A' $$;
create function pg_temp.save(a int, c int, e int, note text default null, rules int default null) returns text language sql as $$ select pg_temp.try(format('select public.results_save(%L,%L,%L,%L,%L,%L,%L)', pg_temp.id('c', 1), 'V2022A', a, c, e, note, rules)) $$;
create function pg_temp.can() returns jsonb language sql as $$ select public.results_overview(null, 'V2022A')->'can' $$;
create function pg_temp.work(l uuid, course text) returns text language sql as $$ select pg_temp.try(format('insert into public.assignments(lecturer_id, course_code, title) values (%L, %L, %L)', l, course, 'Plan set')) $$;

insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2022.test' from generate_series(1, 6) n;
insert into public.staff_roles(code, name) values ('marks_clerk22', 'Marks clerk');
insert into public.role_permissions(role, module, level) values ('marks_clerk22', 'results', 'write') on conflict (role, module) do update set level = 'write';
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin','u1@v2022.test','administrator','approved'), (pg_temp.id('a',2),'Officer','u2@v2022.test','exam_officer','approved'),
  (pg_temp.id('a',3),'Tutor','u3@v2022.test','tutor','approved'), (pg_temp.id('a',4),'Clerk','u4@v2022.test','marks_clerk22','approved'), (pg_temp.id('a',5),'Coordinator','u5@v2022.test','academic','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2022A','Revit','V2022',1000), ('V2022B','CAD','V2022',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2022A' from public.lecturers where user_id = pg_temp.id('a',3);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2022',2037,1,now() - interval '3 days',now() - interval '1 day',false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) values (pg_temp.id('c',1), pg_temp.id('a',6), pg_temp.id('b',1), 'submitted', 'V2022-001', 'approved', '{"surname":"Bello","firstName":"Ada"}');
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values (pg_temp.id('c',1),'V2022A',1000,false);

insert into r select 'the exam officer role is built in', is_system from public.staff_roles where code = 'exam_officer';
-- An administrator types marks for one student, with a note.
select pg_temp.be(1); set local role authenticated;
insert into r select 'an administrator enters and corrects, but does not publish', pg_temp.can() = '{"upload":true,"publish":false,"reopen":true}';
insert into r select 'marks can be typed one at a time, with a note', pg_temp.save(36, null, null, ' CA is late ') = 'ok' and (pg_temp.res()).attendance = 36 and (pg_temp.res()).total is null and (pg_temp.res()).staff_note = 'CA is late' and (pg_temp.res()).graded_by = pg_temp.id('a',1);
insert into r select 'a mark over the limit, no mark, old limits or a long note are refused', pg_temp.save(41, 1, 1) like '22023 Scores must be Attendance 0-40%' and pg_temp.save(null, null, null) like '22023 Enter at least one%' and pg_temp.save(1, 1, 1, null, -1) like '22023 The score limits have changed%' and pg_temp.save(1, 1, 1, repeat('x', 501)) like '22023 Keep the note%';
insert into r select 'a course the student is not on is refused', pg_temp.try($q$select public.results_save(pg_temp.id('c',1),'V2022B',1,1,1)$q$) like '22023 The student is not active%';
insert into r select 'the marks are completed', pg_temp.save(36, 25, 27, 'Checked') = 'ok' and (pg_temp.res()).total = 88;
insert into r select 'an administrator cannot approve, send back or publish', pg_temp.try('select public.results_approve(array[(pg_temp.res()).id])') like '42501 Only the Academic Coordinator%' and pg_temp.try($q$select public.results_send_back((pg_temp.res()).id, 'long enough reason')$q$) like '42501%'
  and pg_temp.try('select public.results_publish(array[(pg_temp.res()).id])') like '42501 Only the Academic Coordinator%' and pg_temp.try('select public.publish_result((pg_temp.res()).id)') like '42501%' and public.results_waiting() = '{"approve":0,"publish":0}';
reset role;
select pg_temp.be(4); set local role authenticated;
insert into r select 'nor can a role that only has the results permission', pg_temp.can() = '{"upload":true,"publish":false,"reopen":true}' and pg_temp.try('select public.results_approve(array[(pg_temp.res()).id])') like '42501%' and pg_temp.save(36, 25, 27, 'Checked') = 'ok'; reset role;
select pg_temp.be(3); set local role authenticated;
insert into r select 'nor a tutor, who cannot use the office form either', pg_temp.try('select public.results_approve(array[(pg_temp.res()).id])') like '42501%' and pg_temp.save(1, 1, 1) like '42501%'; reset role;

-- The exam officer sends it back, the tutor corrects it, the officer approves and publishes.
select pg_temp.be(2); set local role authenticated;
insert into r select 'the exam officer sees it waiting', pg_temp.can()->>'publish' = 'true' and (public.results_waiting()->>'approve')::int >= 1;
insert into r select 'an unapproved result cannot be published', public.results_publish(array[(pg_temp.res()).id]) = 0 and pg_temp.try('select public.publish_result((pg_temp.res()).id)') like '22023 Approve this result%';
insert into r select 'sending back needs a reason', pg_temp.try($q$select public.results_send_back((pg_temp.res()).id, 'short')$q$) like '22023 Say what%' and pg_temp.try($q$select public.results_send_back((pg_temp.res()).id, 'CA does not match the script')$q$) = 'ok' and (pg_temp.res()).returned_at is not null; reset role;
select pg_temp.be(3); set local role authenticated;
insert into r select 'the tutor sees why', (select x->'result'->>'staff_note' = 'CA does not match the script' and x->'result'->>'returned_at' is not null from jsonb_array_elements(public.tutor_roster()) x where x->>'student_id' = 'V2022-001');
select public.tutor_save_result(pg_temp.id('c',1), 'V2022A', 36, 20, 27);
insert into r select 'a corrected mark is waiting for approval again', (pg_temp.res()).returned_at is null and (pg_temp.res()).total = 83; reset role;
select pg_temp.be(2); set local role authenticated;
insert into r select 'approving works once', public.results_approve(array[(pg_temp.res()).id]) = 1 and public.results_approve(array[(pg_temp.res()).id]) = 0 and (pg_temp.res()).approved_by = pg_temp.id('a',2); reset role;
select pg_temp.be(3); set local role authenticated; select public.tutor_save_result(pg_temp.id('c',1), 'V2022A', 36, 21, 27);
insert into r select 'changing an approved mark withdraws the approval', (pg_temp.res()).approved_at is null; reset role;
select pg_temp.be(5); set local role authenticated;
insert into r select 'the coordinator approves and publishes', public.results_approve(array[(pg_temp.res()).id]) = 1 and public.results_publish(array[(pg_temp.res()).id]) = 1 and (pg_temp.res()).published_at is not null and (pg_temp.res()).approved_at is not null;
insert into r select 'a published result is reopened, not sent back or typed over', pg_temp.try($q$select public.results_send_back((pg_temp.res()).id, 'long enough reason')$q$) like '22023 This result is published%' and pg_temp.save(1, 1, 1) like '22023 This result is published%'; reset role;
insert into r select 'every step is in the activity log', (select count(distinct action) from public.audit_log where action in ('result_saved','result_revised','result_sent_back','result_approved','result_published') and (target = (pg_temp.res()).id::text or target like pg_temp.id('c',1) || ':%')) = 5;
select pg_temp.be(6); set local role authenticated;
insert into r select 'a student never sees the staff note', position('staff_note' in public.my_full_result()::text) = 0 and (select count(*) from public.exam_results) = 0 and pg_temp.try('select public.results_approve(array[(pg_temp.res()).id])') like '42501%'; reset role;
select pg_temp.be(1); set local role authenticated; select public.reopen_result_for_correction((pg_temp.res()).id, 'Script marked again');
insert into r select 'a reopened result must be approved again', (pg_temp.res()).approved_at is null and (pg_temp.res()).published_at is null;

reset role;
insert into r select 'only staff pages read the note', array_agg(proname::text order by proname) = array['results_move','results_overview','results_save','results_send_back','tutor_roster'] from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%staff_note%';
select pg_temp.be(1); set local role authenticated;
-- Assignments set by the office.
insert into r select 'an administrator sets an assignment for a tutor of the course only', pg_temp.work((select id from public.lecturers where user_id = pg_temp.id('a',3)), 'V2022A') = 'ok' and pg_temp.work((select id from public.lecturers where user_id = pg_temp.id('a',3)), 'V2022B') like '42501%'; reset role;
select pg_temp.be(2); set local role authenticated;
insert into r select 'an exam officer does not set assignments', pg_temp.work((select id from public.lecturers where user_id = pg_temp.id('a',3)), 'V2022A') <> 'ok'; reset role;
set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.results_approve(array[gen_random_uuid()])') like '42501%' and pg_temp.try('select public.results_waiting()') like '42501%' and pg_temp.save(1, 1, 1) like '42501%'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.22 checks failed'; end if; end $$;
rollback;
