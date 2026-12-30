-- V20.14: Exam Portal marks fill course results, results stay closed until complete, and the letterhead (104). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000014' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.res(n int, course text) returns public.exam_results language sql security definer as $$ select * from public.exam_results where application_id = pg_temp.id('c', n) and course_code = course $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2014.test' from generate_series(1, 6) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin Fourteen','u1@v2014.test','administrator','approved'), (pg_temp.id('a',2),'Tutor Fourteen','u2@v2014.test','tutor','approved'), (pg_temp.id('a',6),'Officer Fourteen','u6@v2014.test','exam_officer','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2014A','Revit','V2014',1000), ('V2014B','CAD','V2014',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2014A' from public.lecturers where user_id = pg_temp.id('a',2);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2014',2036,1,now() - interval '3 days',now() - interval '1 day',false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) select pg_temp.id('c',n), pg_temp.id('a',n), pg_temp.id('b',1), 'submitted', 'V2014-00' || n, 'approved', jsonb_build_object('surname','Student','firstName','S' || n) from generate_series(3, 5) n;
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values (pg_temp.id('c',3),'V2014A',1000,false), (pg_temp.id('c',3),'V2014B',1000,true), (pg_temp.id('c',4),'V2014A',1000,false), (pg_temp.id('c',5),'V2014A',1000,false);

-- Two paper exams for one course: the Exams mark is their average out of 30, and waits until both are marked.
select pg_temp.be(1); set local role authenticated;
insert into public.portal_exams(id, title, course_code, intake_id, created_by, duration_minutes, exam_mode, paper_total) values (pg_temp.id('e',1),'Paper 1','V2014A',pg_temp.id('b',1),pg_temp.id('a',1),60,'paper',50), (pg_temp.id('e',2),'Paper 2','V2014A',pg_temp.id('b',1),pg_temp.id('a',1),60,'paper',20);
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values (pg_temp.id('e',1),'S3 Student','u3@v2014.test','V2014-003'), (pg_temp.id('e',2),'S3 Student','u3@v2014.test','V2014-003'), (pg_temp.id('e',1),'S4 Student','u4@v2014.test','V2014-004');
select public.portal_exam_set_status(pg_temp.id('e',1),'published'), public.portal_exam_set_status(pg_temp.id('e',2),'published');
select public.portal_exam_offline_marks(pg_temp.id('e',1), '[{"student_id":"V2014-003","mark":"40"},{"student_id":"V2014-004","mark":"25"}]', 'paper', null, true);
insert into r select 'one of two exams marked: no Exams mark yet', (pg_temp.res(3,'V2014A')).id is null;
insert into r select 'a student with one exam has it at once, out of 30', (pg_temp.res(4,'V2014A')).exams = 15 and (pg_temp.res(4,'V2014A')).exams_source = 'exam_portal' and (pg_temp.res(4,'V2014A')).total is null and (pg_temp.res(4,'V2014A')).band is null;
select public.portal_exam_offline_marks(pg_temp.id('e',2), '[{"student_id":"V2014-003","mark":"12"}]', 'paper', null, true);
insert into r select 'both marked: 80% and 60% make 21 out of 30', (pg_temp.res(3,'V2014A')).exams = 21;
select public.portal_exam_offline_marks(pg_temp.id('e',2), '[{"student_id":"V2014-003","mark":"16"}]', 'paper', null, true);
insert into r select 'a changed mark follows', (pg_temp.res(3,'V2014A')).exams = 24; reset role;
insert into r select 'the change is in the activity log', exists (select 1 from public.audit_log where action = 'result_exam_mark_updated' and target like '%:V2014A' and note like '%21 to 24%');

-- Only a complete result can be published.
select pg_temp.be(1); set local role authenticated;
select pg_temp.be(6); insert into r select 'an incomplete result cannot be published', pg_temp.try($q$select public.publish_result((pg_temp.res(3,'V2014A')).id)$q$) like '22023 These marks must be entered%' and public.results_publish(array[(pg_temp.res(3,'V2014A')).id]) = 0 and public.results_approve(array[(pg_temp.res(3,'V2014A')).id]) = 0; reset role;
insert into r select 'not even by a direct change', pg_temp.try($q$update public.exam_results set published_at = now() where id = (pg_temp.res(3,'V2014A')).id$q$) like '23514%';

-- A tutor saves what is ready.
select pg_temp.be(2); set local role authenticated;
insert into r select 'a tutor sees the mark the Exam Portal filled in', (select x->'result'->>'exams' = '24' and x->'result'->>'exams_source' = 'exam_portal' from jsonb_array_elements(to_jsonb(public.tutor_roster())) x where x->>'student_id' = 'V2014-003' and x->>'course_code' = 'V2014A');
select public.tutor_save_result(pg_temp.id('c',3),'V2014A',35,null,null);
insert into r select 'one mark can be saved, and the exam mark stays', (pg_temp.res(3,'V2014A')).attendance = 35 and (pg_temp.res(3,'V2014A')).ca is null and (pg_temp.res(3,'V2014A')).exams = 24 and (pg_temp.res(3,'V2014A')).total is null;
insert into r select 'nothing at all, or too much, is refused', pg_temp.try($q$select public.tutor_save_result(pg_temp.id('c',3),'V2014A',null,null,null)$q$) like '%at least one mark%' and pg_temp.try($q$select public.tutor_save_result(pg_temp.id('c',3),'V2014A',41,null,null)$q$) like '%0-40%';
insert into s select 'bulk', public.tutor_bulk_save_results(jsonb_build_array(jsonb_build_object('application_id',pg_temp.id('c',3),'course_code','V2014A','attendance',null,'ca',20,'exams',null)));
insert into r select 'an empty cell keeps the saved mark', (select v->>'saved' from s where k = 'bulk') = '1' and (pg_temp.res(3,'V2014A')).attendance = 35 and (pg_temp.res(3,'V2014A')).total = 79 and (pg_temp.res(3,'V2014A')).band = 'Distinction';
select public.tutor_save_result(pg_temp.id('c',4),'V2014A',30,20,18); reset role;
select pg_temp.be(1); set local role authenticated; select public.portal_exam_offline_marks(pg_temp.id('e',1), '[{"student_id":"V2014-004","mark":"50"}]', 'paper', null, true); reset role;
insert into r select 'a mark a tutor typed is never overwritten', (pg_temp.res(4,'V2014A')).exams = 18 and (pg_temp.res(4,'V2014A')).exams_source = 'manual';

-- The student: nothing before, everything after. A deferred course does not hold it.
select pg_temp.be(3); set local role authenticated; select public.student_portal_enter(); insert into s select 'before', jsonb_build_object('full', public.my_full_result(), 'portal', public.portal_data(), 'record', public.student_academic_record(null), 'exams', public.my_exam_results(), 'list', public.student_portal_exams()); reset role;
insert into r select 'before publishing no page has a mark', (select v->'full'->>'state' = 'held' and v->'full'->>'total' = '1' and (v->'full'->'courses'->0->'progress') - 'parts' = '{"attendance":true,"ca":true,"exams":true,"published":false}' and not jsonb_path_exists(v, '$.portal.**.total ? (@ == 79)') and not jsonb_path_exists(v, '$.record.**.total ? (@ == 79)')
  and not jsonb_path_exists(v, '$.exams.sets[*].exams[*].result.score') and not jsonb_path_exists(v, '$.list[*].score ? (@ != null)') from s where k = 'before');
select pg_temp.be(6); set local role authenticated; select public.results_approve(array[(pg_temp.res(3,'V2014A')).id]); select public.publish_result((pg_temp.res(3,'V2014A')).id); reset role;
select pg_temp.be(3); set local role authenticated; insert into s select 'after', jsonb_build_object('full', public.my_full_result(), 'portal', public.portal_data(), 'exams', public.my_exam_results(), 'list', public.student_portal_exams()); reset role;
insert into r select 'after it, the total, the slips and the exam marks open together', (select v->'full'->>'state' = 'ready' and v->'full'->'courses'->0->>'total' = '79' and jsonb_path_exists(v, '$.portal.**.total ? (@ == 79)') and jsonb_path_exists(v, '$.exams.sets[*].exams[*].result.score') and jsonb_path_exists(v, '$.list[*].score ? (@ != null)') from s where k = 'after');
insert into r select 'the student is told once', (select count(*) from public.student_notifications where user_id = pg_temp.id('a',3) and event_key = 'result_published') = 1;
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claim.role','service_role',true), set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role; insert into r select 'the Exam Portal still gets no score', (select bool_and(x->>'graded_score' is null and x->>'score' is null and x->>'full_result_ready' = 'true' and x->'history' @> '[]' and x::text !~ '"(final_score|max_score)"') from jsonb_array_elements(public.portal_exam_candidate_exams('u3@v2014.test','V2014-003')->'exams') x); reset role;
select pg_temp.be(1); set local role authenticated; select public.portal_exam_offline_marks(pg_temp.id('e',2), '[{"student_id":"V2014-003","mark":"20"}]', 'paper', null, true);
insert into r select 'a published result does not move under the student', (pg_temp.res(3,'V2014A')).exams = 24;
select public.reopen_result_for_correction((pg_temp.res(3,'V2014A')).id, 'Paper 2 was marked again');
insert into r select 'reopening takes the new exam mark', (pg_temp.res(3,'V2014A')).exams = 27 and (pg_temp.res(3,'V2014A')).published_at is null;
select pg_temp.be(6); select public.results_approve(array[(pg_temp.res(3,'V2014A')).id]); select public.publish_result((pg_temp.res(3,'V2014A')).id); reset role;
update public.application_courses set deferred = false where application_id = pg_temp.id('c',3) and course_code = 'V2014B';
select pg_temp.be(3); set local role authenticated; insert into r select 'one more course does not hold back the published one', public.my_full_result()->>'state' = 'ready' and public.my_full_result()->>'complete' = 'false' and jsonb_path_exists(public.portal_data(), '$.**.total ? (@ == 82)'); reset role;

-- The letterhead.
insert into public.institution_document_identity_profiles(id, label, organisation_name, letterhead_name, postal_address, phone, logo_path, logo_mime) values (pg_temp.id('d',1),'New letterhead','AH Consult Ltd','AH Student Hub','2 New Road, Bauchi','080','logos/new.png','image/png');
set local role service_role; select set_config('request.jwt.claim.role','service_role',true), set_config('request.jwt.claims','{"role":"service_role"}',true);
insert into r select 'only an administrator can publish a letterhead', pg_temp.try($q$select public.ahct_publish_document_identity(pg_temp.id('d',1), pg_temp.id('a',2))$q$) like '%administrator required%' and pg_temp.try($q$select public.ahct_publish_document_identity(pg_temp.id('d',1), pg_temp.id('a',1))$q$) = 'ok'; reset role;
insert into r select 'its name, address and logo are used', (select letterhead_name = 'AH Student Hub' and postal_address = '2 New Road, Bauchi' and logo_path = 'logos/new.png' from public.institution_document_identity where id = true);
insert into r select 'an empty or very long name is refused', pg_temp.try($q$update public.institution_document_identity set letterhead_name = ' '$q$) like '23514%' and pg_temp.try($q$update public.institution_document_identity set letterhead_name = repeat('a', 41)$q$) like '23514%';
grant usage on schema storage to authenticated; grant select on storage.objects to authenticated;
insert into storage.objects(bucket_id, name) values ('institution-document-logos','logos/new.png'), ('institution-document-logos','logos/draft.png');
select pg_temp.be(3); set local role authenticated; insert into r select 'a student can open the published logo and no draft', (select array_agg(name) from storage.objects where bucket_id = 'institution-document-logos') = array['logos/new.png'] and public.my_exam_results()->'institution'->>'letterhead_name' = 'AH Student Hub'; reset role;
set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.my_full_result()') like '42501%' and pg_temp.try($q$select public.is_published_document_logo('logos/new.png')$q$) like '42501%'; reset role;
insert into r select 'browsers cannot call the inner steps', not has_function_privilege('authenticated','public.course_exam_sync(uuid,text)','execute') and not has_function_privilege('authenticated','public.course_exam_mark(uuid,text)','execute') and not has_function_privilege('authenticated','public.application_results_ready(uuid)','execute') and not has_function_privilege('authenticated','public.portal_exam_result_open(uuid)','execute');

select case when ok then 'PASS  ' else 'FAIL  ' end || name from r;
do $$ declare bad text; begin select string_agg(name, '; ') into bad from r where ok is distinct from true; if bad is not null then raise exception 'V20.14 checks failed: %', bad; end if; end $$;
rollback;
