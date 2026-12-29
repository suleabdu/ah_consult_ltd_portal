-- V20.12: portal entry, the ID as first password, paper and practical marks, marked exams and the full result (102, 104). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000012a' || n u) x $$;
create function pg_temp.pw(n int, p text) returns boolean language sql security definer set search_path = public, extensions as $$ select crypt(p, encrypted_password) = encrypted_password from auth.users where id = ('00000000-0000-0000-0000-0000000012a' || n)::uuid $$;

insert into auth.users(id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-0000000012a' || n)::uuid, 'u' || n || '@v2012.test', case when n in (3,4,7) then '{"created_from":"internal_registration"}'::jsonb else '{}' end from generate_series(1, 8) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-0000000012a1','Admin Twelve','u1@v2012.test','administrator','approved'), ('00000000-0000-0000-0000-0000000012a2','Tutor Twelve','u2@v2012.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2012A','Revit','V2012',1000), ('V2012B','CAD','V2012',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values ('00000000-0000-0000-0000-0000000012b1','V2012',2035,1,now() - interval '3 days',now() - interval '1 day',false);

-- The ID as first password.
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) values
 ('00000000-0000-0000-0000-0000000012c3','00000000-0000-0000-0000-0000000012a3','00000000-0000-0000-0000-0000000012b1','submitted',null,'pending','{"surname":"Bello","firstName":"Ada","source":"internal_registration"}'),
 ('00000000-0000-0000-0000-0000000012c4','00000000-0000-0000-0000-0000000012a4','00000000-0000-0000-0000-0000000012b1','submitted','V2012-004','approved','{"surname":"Eze","firstName":"Ngozi"}'),
 ('00000000-0000-0000-0000-0000000012c5','00000000-0000-0000-0000-0000000012a5','00000000-0000-0000-0000-0000000012b1','submitted','V2012-005','approved','{"surname":"Musa","firstName":"Bala"}'),
 ('00000000-0000-0000-0000-0000000012c6','00000000-0000-0000-0000-0000000012a6','00000000-0000-0000-0000-0000000012b1','submitted','V2012-006','approved','{"surname":"Obi","firstName":"Uche"}');
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values ('00000000-0000-0000-0000-0000000012c3','V2012A',1000,false), ('00000000-0000-0000-0000-0000000012c4','V2012A',1000,false), ('00000000-0000-0000-0000-0000000012c4','V2012B',1000,false),
 ('00000000-0000-0000-0000-0000000012c5','V2012A',1000,false), ('00000000-0000-0000-0000-0000000012c5','V2012B',1000,true), ('00000000-0000-0000-0000-0000000012c6','V2012A',1000,false);
insert into r select 'a student ID becomes the password of an office-made account at once', pg_temp.pw(4, 'V2012-004') and not pg_temp.pw(4, '12345678') and (select raw_user_meta_data->>'must_change_password' from auth.users where id = '00000000-0000-0000-0000-0000000012a4') = 'false';
insert into r select 'an account the person made themselves is left alone', (select encrypted_password is null from auth.users where id = '00000000-0000-0000-0000-0000000012a5');
select public.student_set_temporary_password('00000000-0000-0000-0000-0000000012a3');
insert into r select 'without an ID the account is locked, not opened with a shared password', not pg_temp.pw(3, '12345678') and (select length(encrypted_password) > 20 from auth.users where id = '00000000-0000-0000-0000-0000000012a3');
select pg_temp.be(1); update public.applications set status = 'approved', admission_decision = 'approved' where id = '00000000-0000-0000-0000-0000000012c3';
insert into r select 'admission issues the ID and the password follows it', (select student_id is not null from public.applications where id = '00000000-0000-0000-0000-0000000012c3') and pg_temp.pw(3, (select student_id from public.applications where id = '00000000-0000-0000-0000-0000000012c3'));
update auth.users set last_sign_in_at = now(), encrypted_password = crypt('my-own-pass-9', gen_salt('bf', 4)) where id = '00000000-0000-0000-0000-0000000012a3';
select public.student_set_temporary_password('00000000-0000-0000-0000-0000000012a3');
insert into r select 'a password the student chose is never replaced', pg_temp.pw(3, 'my-own-pass-9');
update auth.users set last_sign_in_at = now(), encrypted_password = crypt('12345678', gen_salt('bf', 4)) where id = '00000000-0000-0000-0000-0000000012a4';
select public.student_set_temporary_password('00000000-0000-0000-0000-0000000012a4');
insert into r select 'the old shared password is replaced even after a sign-in', pg_temp.pw(4, 'V2012-004');
insert into r select 'staff never get one, and browsers cannot set one', pg_temp.try($q$select public.student_set_temporary_password('00000000-0000-0000-0000-0000000012a1')$q$) like '%Staff accounts%' and not has_function_privilege('authenticated', 'public.student_set_temporary_password(uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.student_first_passwords', 'select') and not has_function_privilege('authenticated', 'public.registration_id_for(uuid,uuid)', 'execute');
select pg_temp.be(4); set local role authenticated; insert into r select 'the reminder knows the ID is still in use', public.student_password_is_id(); reset role;
select pg_temp.be(3); set local role authenticated; insert into r select 'and that a chosen password is not', not public.student_password_is_id(); reset role;
insert into r select 'the data download refuses an ID password', pg_get_functiondef('public.my_data_export()'::regprocedure) like '%student_password_is_id()%';

-- Entering the portal.
select pg_temp.be(4); set local role authenticated;
insert into s select 'enter', jsonb_build_array(public.student_portal_access(), public.student_portal_enter()); insert into r select 'an admitted student goes in without a confirmation, and stays in', (select v from s where k = 'enter') = '[false,true]' and public.student_portal_access() and public.student_portal_enter(); reset role;
insert into r select 'entering is recorded once', (select count(*) from public.audit_log where action = 'student_portal_transition' and target = 'V2012-004') = 1;
select pg_temp.be(7); set local role authenticated; insert into r select 'someone not admitted does not', not public.student_portal_enter(); reset role;
set local role anon; insert into r select 'visitors are refused everywhere', pg_temp.try('select public.student_portal_enter()') like '42501%' and pg_temp.try('select public.my_full_result()') like '42501%' and pg_temp.try($q$select public.portal_exam_offline_marks(gen_random_uuid(), '[{}]', 'paper')$q$) like '42501%'; reset role;

-- A paper exam with only a total, and an online exam with questions.
select pg_temp.be(1); set local role authenticated;
insert into public.portal_exams(id, title, course_code, intake_id, created_by, duration_minutes, exam_mode, pass_mark) values
 ('00000000-0000-0000-0000-0000000012e1','Revit paper','V2012A','00000000-0000-0000-0000-0000000012b1','00000000-0000-0000-0000-0000000012a1',60,'paper',25), ('00000000-0000-0000-0000-0000000012e2','CAD online','V2012B','00000000-0000-0000-0000-0000000012b1','00000000-0000-0000-0000-0000000012a1',60,'online',5);
insert into public.portal_exam_questions(id, exam_id, kind, prompt, marks, position) values ('00000000-0000-0000-0000-0000000012f1','00000000-0000-0000-0000-0000000012e2','essay','Explain layers',6,1), ('00000000-0000-0000-0000-0000000012f2','00000000-0000-0000-0000-0000000012e2','essay','Explain blocks',4,2);
insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) values ('00000000-0000-0000-0000-0000000012d4','00000000-0000-0000-0000-0000000012e1','Eze Ngozi','u4@v2012.test','V2012-004'), ('00000000-0000-0000-0000-0000000012d5','00000000-0000-0000-0000-0000000012e1','Musa Bala','u5@v2012.test','V2012-005'),
 ('00000000-0000-0000-0000-0000000012d6','00000000-0000-0000-0000-0000000012e1','Obi Uche','u6@v2012.test','V2012-006'), ('00000000-0000-0000-0000-0000000012d7','00000000-0000-0000-0000-0000000012e2','Eze Ngozi','u4@v2012.test','V2012-004');
create function pg_temp.off(e int, rows jsonb, save boolean default true) returns jsonb language sql as $$ select public.portal_exam_offline_marks(('00000000-0000-0000-0000-0000000012e' || e)::uuid, rows, 'paper', null, save) $$;
create function pg_temp.why(e int, j jsonb) returns text language sql as $$ select coalesce(pg_temp.off(e, jsonb_build_array(j), false)->'rows'->0->>'message', '') $$;
insert into r select 'a draft cannot be marked and a paper exam needs a total', pg_temp.try($q$select pg_temp.off(1, '[{"student_id":"V2012-004","mark":"1"}]')$q$) like '22023 Publish the exam%' and pg_temp.try($q$select public.portal_exam_set_status('00000000-0000-0000-0000-0000000012e1','published')$q$) like '%question%';
update public.portal_exams set paper_total = 50 where id = '00000000-0000-0000-0000-0000000012e1';
select public.portal_exam_set_status('00000000-0000-0000-0000-0000000012e1','published'), public.portal_exam_set_status('00000000-0000-0000-0000-0000000012e2','published');
insert into s select 'check', pg_temp.off(1, '[{"row":2,"student_id":"v2012-004","mark":"40"},{"row":3,"student_id":"V2012-004","mark":"41"},{"row":4,"student_id":"V2012-005","mark":"absent"},{"row":5,"student_id":"NOPE","mark":"3"},{"row":6,"student_id":"V2012-006","mark":"51"}]', false);
insert into r select 'checking a list reports duplicates, unknown students and wrong marks, and saves nothing', (select v->'counts' from s where k = 'check') = '{"new":2,"change":0,"same":0,"error":3}' and (select v->'rows'->1->>'message' from s where k = 'check') like '%more than once%' and not exists (select 1 from public.portal_exam_attempts where exam_id = '00000000-0000-0000-0000-0000000012e1');
insert into r select 'an empty mark is never zero', pg_temp.why(1, '{"student_id":"V2012-006","mark":""}') like 'The mark is empty%' and pg_temp.why(1, '{"student_id":"V2012-006","mark":"-1"}') like 'The mark must be%';
insert into r select 'a different name must be confirmed', pg_temp.off(1, '[{"student_id":"V2012-006","name":"Someone Else","mark":"10"}]')->'counts'->>'error' = '1' and pg_temp.off(1, '[{"student_id":"V2012-006","name":"uche OBI","mark":"10"}]', false)->'counts'->>'new' = '1';
insert into s select 'save', pg_temp.off(1, '[{"student_id":"V2012-004","mark":"40.5"},{"student_id":"V2012-005","mark":"ABS"}]');
insert into s select 'again', pg_temp.off(1, '[{"student_id":"V2012-004","mark":"40.5"},{"student_id":"V2012-005","absent":true}]'); insert into s select 'change', pg_temp.off(1, '[{"student_id":"V2012-004","mark":"45"}]');
insert into r select 'the same list twice changes nothing, a new mark shows the old one', (select v->'counts'->>'same' from s where k = 'again') = '2' and (select v->'rows'->0->'before'->>'mark' from s where k = 'change') = '40.50';
insert into r select 'the mark is complete and the absent student has zero', (select status = 'graded' and not needs_marking and final_score = 45 and max_score = 50 and mode = 'paper' and graded_by_name = 'Admin Twelve' from public.portal_exam_attempts where candidate_id = '00000000-0000-0000-0000-0000000012d4') and (select absent and final_score = 0 and not needs_marking from public.portal_exam_attempts where candidate_id = '00000000-0000-0000-0000-0000000012d5');
insert into r select 'marks per question need every question', pg_temp.why(2, '{"student_id":"V2012-004","scores":{"00000000-0000-0000-0000-0000000012f1":"5"}}') like 'Enter a mark for every%' and pg_temp.why(2, '{"student_id":"V2012-004","scores":{"00000000-0000-0000-0000-0000000012f1":"7","00000000-0000-0000-0000-0000000012f2":"1"}}') like '%higher than%';
insert into s select 'perq', pg_temp.off(2, '[{"student_id":"V2012-004","scores":{"00000000-0000-0000-0000-0000000012f1":"5","00000000-0000-0000-0000-0000000012f2":"1.5"}}]');
insert into r select 'and add up', (select v->'counts'->>'new' from s where k = 'perq') = '1' and (select final_score = 6.5 and max_score = 10 and not needs_marking from public.portal_exam_attempts where candidate_id = '00000000-0000-0000-0000-0000000012d7');
insert into r select 'how it is taken is fixed after the first mark', pg_temp.try($q$update public.portal_exams set paper_total = 60 where id = '00000000-0000-0000-0000-0000000012e1'$q$) like '%cannot change after%'; reset role;
insert into r select 'the marks are in the activity log', (select count(*) from public.audit_log where action = 'portal_exam_offline_marked' and actor_name = 'Admin Twelve') = 4;
select pg_temp.be(2); set local role authenticated; insert into r select 'a tutor who does not teach the course cannot mark or remove', pg_temp.try($q$select pg_temp.off(1, '[{}]')$q$) like '42501%' and pg_temp.try($q$select public.portal_exam_offline_clear(gen_random_uuid())$q$) like '42501%'; reset role;
set local role service_role; insert into r select 'a paper exam cannot be started online', pg_temp.try($q$select public.portal_exam_start('u6@v2012.test','V2012-006','00000000-0000-0000-0000-0000000012e1',repeat('a',64),null,null)$q$) like '%EXAM_NOT_ONLINE%'; reset role;

-- Finished marking shows as marked; the full result opens only when attendance, CA and exams are in and published for every course (V20.14).
select pg_temp.be(4); set local role authenticated; insert into r select 'nothing before publishing', public.my_full_result()->>'state' = 'held' and public.my_full_result()->>'published' = '0' and not jsonb_path_exists(public.my_exam_results(), '$.sets[*].exams[*].result.score'); reset role;
select pg_temp.be(1); set local role authenticated; select public.portal_exam_publish_results('00000000-0000-0000-0000-0000000012e1', true); reset role;
set local role service_role; insert into s select 'login', public.portal_exam_candidate_exams('U4@v2012.test','v2012-004'); reset role;
insert into r select 'the Exam Portal shows what is marked, never a score', (select v->>'candidate_ref' from s where k = 'login') = 'V2012-004' and (select x->>'result_ready' = 'true' and x->>'full_result_ready' = 'false' and x->>'exam_mode' = 'paper' from s, jsonb_array_elements(v->'exams') x where k = 'login' and x->>'title' = 'Revit paper')
  and (select bool_and(x->>'graded_score' is null and x->>'graded_max' is null and x->>'graded_passed' is null and x->>'score' is null) from s, jsonb_array_elements(v->'exams') x where k = 'login');
create function pg_temp.marks(id text, course text, a text, c text) returns jsonb language sql as $$ select public.results_import(jsonb_build_array(jsonb_build_object('row', 2, 'student_id', id, 'name', '', 'course_code', course, 'attendance', a, 'ca', c, 'exams', '')), true) $$;
-- V20.22: the coordinator approves, then publishes.
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000012a9','u9@v2012.test');
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-0000000012a9','Coordinator Twelve','u9@v2012.test','academic','approved');
create function pg_temp.pub(id text, course text) returns int language plpgsql as $$ declare l uuid[]; begin perform pg_temp.be(9); l := array(select (x->>'result_id')::uuid from jsonb_array_elements(public.results_overview(null, course)->'rows') x where x->>'student_id' = id and x->>'result_id' is not null); perform public.results_approve(l); return public.results_publish(l); end $$;
select pg_temp.be(1); set local role authenticated; select pg_temp.marks('V2012-004','V2012A','36','24'); insert into s select 'pubA', to_jsonb(pg_temp.pub('V2012-004','V2012A')); reset role;
select pg_temp.be(4); set local role authenticated; insert into s select 'held', public.my_full_result(); insert into s select 'mine0', public.my_exam_results(); reset role;
insert into r select 'one of two courses out: the full result is held and carries no marks', (select v->>'state' = 'held' and v->>'published' = '1' and v->>'total' = '2' and v::text not like '%87%' and v::text !~ '"(average|attendance|ca|exams|grade)": *[0-9"]' from s where k = 'held') and (select not jsonb_path_exists(v, '$.sets[*].exams[*].result.score') from s where k = 'mine0');
insert into r select 'the checklist says what is recorded for each course', (select x->'progress' = '{"attendance":false,"ca":false,"exams":true,"published":false}' from s, jsonb_array_elements(v->'courses') x where k = 'held' and x->>'code' = 'V2012B') and (select x->'progress' = '{"attendance":true,"ca":true,"exams":true,"published":true}' from s, jsonb_array_elements(v->'courses') x where k = 'held' and x->>'code' = 'V2012A');
select pg_temp.be(1); set local role authenticated; select pg_temp.marks('V2012-005','V2012A','30','20'); select pg_temp.pub('V2012-005','V2012A'); reset role;
select pg_temp.be(5); set local role authenticated; insert into s select 'one', public.my_full_result(); insert into s select 'mine5', public.my_exam_results(); reset role;
insert into r select 'one enrolled course is enough, and an absent exam counts as zero', (select v->>'state' = 'ready' and v->>'total' = '1' and v->'courses'->0->>'total' = '50' and v->'courses'->0->>'exams' = '0' and v->'student'->>'student_id' = 'V2012-005' from s where k = 'one') and (select jsonb_path_exists(v, '$.sets[*].exams[*] ? (@.absent == true && @.state == "published")') from s where k = 'mine5');
select pg_temp.be(6); set local role authenticated; insert into r select 'a student not yet marked is held', public.my_full_result()->>'state' = 'held'; reset role;
select pg_temp.be(1); set local role authenticated; select pg_temp.marks('V2012-004','V2012B','36','24'); select pg_temp.pub('V2012-004','V2012B'); reset role;
select pg_temp.be(4); set local role authenticated; insert into s select 'full', public.my_full_result(); insert into s select 'mine', public.my_exam_results(); reset role;
insert into r select 'all out: every course, the average and the grade', (select v->>'state' = 'ready' and jsonb_array_length(v->'courses') = 2 and v->>'average' = '83.5' and v->>'grade' = 'Distinction' and v->'student'->>'name' = 'Eze Ngozi' and v->>'reference' like 'AHR-%' and v->'institution'->>'letterhead_name' = 'AH Student Hub' from s where k = 'full');
insert into r select 'the exam slips open with it; a total without questions has no section table', (select x->'result'->>'score' = '45.00' and x->'result'->'sections' = 'null' and x->>'exam_mode' = 'paper' from s, jsonb_array_elements(v->'sets'->0->'exams') x where k = 'mine' and x->>'title' = 'Revit paper');
select pg_temp.be(1); set local role authenticated; select public.reopen_result_for_correction((select id from public.exam_results where course_code = 'V2012A' and application_id = '00000000-0000-0000-0000-0000000012c4'), 'Attendance was added up wrongly'); reset role;
select pg_temp.be(4); set local role authenticated; insert into r select 'a reopened course result holds it again, slips included', public.my_full_result()->>'state' = 'held' and not jsonb_path_exists(public.my_exam_results(), '$.sets[*].exams[*].result.score'); reset role;
select pg_temp.be(8); set local role authenticated; insert into r select 'someone without courses has none', public.my_full_result()->>'state' = 'none'; reset role;

-- Removing a mark.
select pg_temp.be(1); set local role authenticated; select public.portal_exam_offline_clear((select id from public.portal_exam_attempts where candidate_id = '00000000-0000-0000-0000-0000000012d5')); reset role;
insert into r select 'a mark entered by mistake can be removed and is logged', not exists (select 1 from public.portal_exam_attempts where candidate_id = '00000000-0000-0000-0000-0000000012d5') and exists (select 1 from public.audit_log where action = 'portal_exam_offline_removed' and note like '%V2012-005%');

-- Finishing a paid form when the ID was already given.
insert into public.applications(id, user_id, intake_id, status, form_data) values ('00000000-0000-0000-0000-0000000012c7','00000000-0000-0000-0000-0000000012a7','00000000-0000-0000-0000-0000000012b1','draft','{"source":"manual_bulk_import"}');
insert into s select 'id', to_jsonb(public.registration_id_for('00000000-0000-0000-0000-0000000012c7','00000000-0000-0000-0000-0000000012b1'));
insert into r select 'a bulk-registered student gets one ID, kept, and it is the password', (select v #>> '{}' from s where k = 'id') = public.registration_id_for('00000000-0000-0000-0000-0000000012c7','00000000-0000-0000-0000-0000000012b1') and pg_temp.pw(7, (select v #>> '{}' from s where k = 'id'));
update public.applications set status = 'paid' where id = '00000000-0000-0000-0000-0000000012c7';
insert into public.payments(application_id, reference, expected_ngn, paid_ngn, verified_at) values ('00000000-0000-0000-0000-0000000012c7','V2012-PAY',1000,1000,now());
insert into s select 'fin', to_jsonb(public.finalize_paid_application('00000000-0000-0000-0000-0000000012c7','{"firstName":"Ife","surname":"Ade","dob":"2000-01-01"}','00000000-0000-0000-0000-0000000012a7/00000000-0000-0000-0000-0000000012c7/p.jpg'));
insert into r select 'their paid form is saved under the same ID', (select v from s where k = 'fin') = (select v from s where k = 'id')
  and (select status = 'submitted' and form_data->>'surname' = 'Ade' and form_data->>'source' = 'manual_bulk_import' from public.applications where id = '00000000-0000-0000-0000-0000000012c7');

select case when ok then 'PASS  ' else 'FAIL  ' end || name from r;
do $$ declare bad text; begin select string_agg(name, '; ') into bad from r where ok is distinct from true; if bad is not null then raise exception 'V20.12 checks failed: %', bad; end if; end $$;
rollback;
