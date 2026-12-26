-- V20.8: course results uploaded, published and reopened by permission (099). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000008a' || n u) x $$;
create function pg_temp.one(sid text, course text, a text, c text, e text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('row', 2, 'student_id', sid, 'course_code', course, 'attendance', a, 'ca', c, 'exams', e)) $$;
create function pg_temp.msg(j jsonb) returns text language sql as $$ select coalesce(public.results_import(j, true)->'rows'->0->>'message', '') $$;

insert into auth.users(id, email) select ('00000000-0000-0000-0000-0000000008a' || n)::uuid, 'u' || n || '@v208.test' from generate_series(1, 7) n;
insert into public.staff_roles(code, name, description, dashboard_modules) values ('records_clerk', 'Records clerk', '', '{}');
insert into public.staff(id, full_name, email, role, status) values
 ('00000000-0000-0000-0000-0000000008a1','Admin Eight','u1@v208.test','administrator','approved'), ('00000000-0000-0000-0000-0000000008a2','Acad Eight','u2@v208.test','academic','approved'),
 ('00000000-0000-0000-0000-0000000008a3','Reg Eight','u3@v208.test','registrar','approved'), ('00000000-0000-0000-0000-0000000008a4','Clerk Eight','u4@v208.test','records_clerk','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V208A','Revit','V208',1000), ('V208B','CAD','V208',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values ('00000000-0000-0000-0000-0000000008b1','V208',2033,1,now() - interval '3 days',now() - interval '1 day',false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) values
 ('00000000-0000-0000-0000-0000000008c1','00000000-0000-0000-0000-0000000008a5','00000000-0000-0000-0000-0000000008b1','submitted','V208-001','approved','{"surname":"Bello","firstName":"Ada"}'),
 ('00000000-0000-0000-0000-0000000008c2','00000000-0000-0000-0000-0000000008a6','00000000-0000-0000-0000-0000000008b1','submitted','V208-002','approved','{"surname":"Eze","firstName":"Ngozi"}'),
 ('00000000-0000-0000-0000-0000000008c3','00000000-0000-0000-0000-0000000008a7','00000000-0000-0000-0000-0000000008b1','submitted',null,'pending','{"surname":"Waiting"}');
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values ('00000000-0000-0000-0000-0000000008c1','V208A',1000,false), ('00000000-0000-0000-0000-0000000008c1','V208B',1000,true),
 ('00000000-0000-0000-0000-0000000008c2','V208A',1000,false), ('00000000-0000-0000-0000-0000000008c3','V208A',1000,false);

insert into r select 'the academic coordinator starts with full access and the registrar with view only', (select level from public.role_permissions where role = 'academic' and module = 'results') = 'write' and (select level from public.role_permissions where role = 'registrar' and module = 'results') = 'read';
set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.results_overview()') like '42501%' and pg_temp.try($q$select public.results_import('[]')$q$) like '42501%' and pg_temp.try($q$select public.results_publish('{}')$q$) like '42501%'; reset role;
select pg_temp.be(5); set local role authenticated;
insert into r select 'students are refused', pg_temp.try('select public.results_overview()') like '42501%' and pg_temp.try($q$select public.results_import('[{}]', true)$q$) like '42501%'; reset role;

-- An administrator uploads.
select pg_temp.be(1); set local role authenticated;
insert into r select 'the list has admitted, active students only', (select jsonb_agg(x->>'student_id' order by x->>'student_id') from jsonb_array_elements(public.results_overview('00000000-0000-0000-0000-0000000008b1')->'rows') x) = '["V208-001","V208-002"]';
insert into s select 'check', public.results_import(pg_temp.one(' v208-001 ', 'v208a', '35', '25.0', '28') || pg_temp.one('V208-002', 'V208A', '30', '', '20') || pg_temp.one('V208-002', 'V208B', '', '', ''));
insert into r select 'checking a file reports each row and saves nothing', (select v->'counts' from s where k = 'check') = '{"new":2,"change":0,"same":0,"error":1}' and (select v->'rows'->0->>'name' from s where k = 'check') = 'Bello Ada' and (select (v->'rows'->0->>'total')::int from s where k = 'check') = 88
  and not exists (select 1 from public.exam_results where course_code = 'V208A');
insert into r select 'an empty mark is never read as zero', (select v->'rows'->1->>'missing' = 'CA' and v->'rows'->1->'marks' = '[30,null,20]' and v->'rows'->1->>'total' is null and v->'rows'->2->>'message' = 'No mark is entered on this row.' from s where k = 'check');
insert into r select 'wrong marks are refused', pg_temp.msg(pg_temp.one('V208-001','V208A','41','1','1')) like 'Attendance must be%' and pg_temp.msg(pg_temp.one('V208-001','V208A','1','1','30.5')) like 'Exams must be%' and pg_temp.msg(pg_temp.one('V208-001','V208A','1','-1','3')) like 'CA must be%' and pg_temp.msg(pg_temp.one('V208-001','V208A','1','x','3')) like 'CA must be%';
insert into r select 'unknown, deferred and undecided students are refused', pg_temp.msg(pg_temp.one('NOPE','V208A','1','1','1')) like 'No student%' and pg_temp.msg(pg_temp.one('V208-001','V208B','1','1','1')) like 'This student is not active%' and pg_temp.msg(pg_temp.one('','V208A','1','1','1')) like 'Student ID and%';
insert into r select 'a repeated row is reported', public.results_import(pg_temp.one('V208-001','V208A','1','1','1') || pg_temp.one('v208-001','V208A','2','2','2'))->'rows'->1->>'message' like '%more than once%';
insert into r select 'an empty or oversized file is refused', pg_temp.try($q$select public.results_import('[]')$q$) like '22023%' and pg_temp.try($q$select public.results_import((select jsonb_agg('{}'::jsonb) from generate_series(1, 1001)))$q$) like '22023%';
insert into s select 'save', public.results_import(pg_temp.one('V208-001','V208A','35','25','28') || pg_temp.one('NOPE','V208A','1','1','1'), true); reset role;
insert into r select 'saving keeps the good rows as drafts and skips the bad ones', (select count(*) from public.exam_results where course_code = 'V208A') = 1 and (select total = 88 and band = 'Distinction' and published_at is null and graded_by = '00000000-0000-0000-0000-0000000008a1' from public.exam_results where course_code = 'V208A');
insert into r select 'the upload is in the activity log under the person who did it', exists (select 1 from public.audit_log where action = 'result_saved' and actor_name = 'Admin Eight' and target like '%:V208A' and note like 'Uploaded from a spreadsheet%');
set local role authenticated; insert into s select 'again', public.results_import(pg_temp.one('V208-001','V208A','35','25','28'), true); insert into s select 'change', public.results_import(pg_temp.one('V208-001','V208A','35','25','20'), true); reset role;
insert into r select 'the same file twice changes nothing; a new mark shows the old one', (select v->'counts'->>'same' from s where k = 'again') = '1' and (select v->'rows'->0->'before'->>'exams' from s where k = 'change') = '28' and (select exams = 20 and revision_no = 2 from public.exam_results where course_code = 'V208A');

-- Publishing.
select pg_temp.be(5); set local role authenticated; insert into r select 'a student sees nothing before publishing', pg_temp.try($q$select public.published_student_results('00000000-0000-0000-0000-0000000008c1')$q$) <> 'ok' or public.published_student_results('00000000-0000-0000-0000-0000000008c1') = '[]'; reset role;
select pg_temp.be(2); set local role authenticated; select public.results_approve((select array_agg((x->>'result_id')::uuid) from jsonb_array_elements(public.results_overview(null, 'V208A')->'rows') x where x->>'result_id' is not null)); insert into s select 'pub', to_jsonb(public.results_publish((select array_agg((x->>'result_id')::uuid) from jsonb_array_elements(public.results_overview(null, 'V208A')->'rows') x where x ? 'result_id' and x->>'result_id' is not null)));
insert into s select 'pub2', to_jsonb(public.results_publish((select array_agg((x->>'result_id')::uuid) from jsonb_array_elements(public.results_overview(null, 'V208A')->'rows') x where x->>'result_id' is not null)));
insert into r select 'a published mark cannot be overwritten by a file', pg_temp.msg(pg_temp.one('V208-001','V208A','1','1','1')) like 'Already published%'; reset role;
insert into r select 'publishing works once and tells the student once', (select v from s where k = 'pub') = '1' and (select v from s where k = 'pub2') = '0' and (select published_at is not null from public.exam_results where course_code = 'V208A') and (select count(*) from public.student_notifications where user_id = '00000000-0000-0000-0000-0000000008a5' and event_key = 'result_published') = 1;

-- Passing it on to other roles.
select pg_temp.be(3); set local role authenticated;
insert into r select 'view only can look, not upload, publish or reopen', pg_temp.try('select public.results_overview()') = 'ok' and public.results_overview()->'can' = '{"upload":false,"publish":false,"reopen":false}' and pg_temp.try($q$select public.results_import('[{}]', true)$q$) like '42501%'
  and pg_temp.try($q$select public.results_publish(array[gen_random_uuid()])$q$) like '42501%' and pg_temp.try($q$select public.publish_result(gen_random_uuid())$q$) like '42501%' and pg_temp.try($q$select public.reopen_result_for_correction(gen_random_uuid(), 'a long enough reason')$q$) like '%do not have permission%'; reset role;
select pg_temp.be(4); set local role authenticated; insert into r select 'a role without the permission sees nothing', pg_temp.try('select public.results_overview()') like '42501%';
insert into r select 'and cannot give it to itself', pg_temp.try($q$select public.admin_save_role('records_clerk','Records clerk','',array['results'],'{"results":"write"}')$q$) <> 'ok'; reset role;
select pg_temp.be(1); set local role authenticated;
insert into r select 'an administrator gives the permission to another role', pg_temp.try($q$select public.admin_save_role('records_clerk','Records clerk','',array['results'],'{"results":"write"}')$q$) = 'ok' and pg_temp.try($q$select public.admin_set_role_action_restrictions('records_clerk',array['results.publish'])$q$) = 'ok' and pg_temp.try($q$select public.admin_set_role_hidden_tabs('records_clerk','{}')$q$) = 'ok' and pg_temp.try($q$select public.admin_set_role_hidden_tabs('registrar',array['admin.results'])$q$) = 'ok'; reset role;
select pg_temp.be(4); set local role authenticated;
insert into s select 'clerk', public.results_import(pg_temp.one('V208-002','V208A','20','20','20'), true);
insert into r select 'that role can now upload, but not publish when publishing is switched off for it', (select v->'counts'->>'new' from s where k = 'clerk') = '1' and public.results_overview()->'can' = '{"upload":true,"publish":false,"reopen":true}' and pg_temp.try($q$select public.results_publish(array[gen_random_uuid()])$q$) like '42501%';
insert into r select 'reopening needs a reason', pg_temp.try($q$select public.reopen_result_for_correction((select (x->>'result_id')::uuid from jsonb_array_elements(public.results_overview(null,'V208A')->'rows') x where x->>'student_id' = 'V208-001'), 'short')$q$) like '%at least 10%';
select public.reopen_result_for_correction((select (x->>'result_id')::uuid from jsonb_array_elements(public.results_overview(null,'V208A')->'rows') x where x->>'student_id' = 'V208-001'), 'Exam script was added up wrongly'); reset role;
insert into r select 'a reopened mark is a draft again', (select published_at is null from public.exam_results e where course_code = 'V208A' and application_id = '00000000-0000-0000-0000-0000000008c1');
select pg_temp.be(2); set local role authenticated; select public.results_approve((select array_agg((x->>'result_id')::uuid) from jsonb_array_elements(public.results_overview(null, 'V208A')->'rows') x where x->>'result_id' is not null)); insert into r select 'the academic coordinator can still publish', pg_temp.try($q$select public.publish_result((select (x->>'result_id')::uuid from jsonb_array_elements(public.results_overview(null,'V208A')->'rows') x where x->>'student_id' = 'V208-001'))$q$) = 'ok'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.8 regression failures'; end if; end $$;
rollback;
