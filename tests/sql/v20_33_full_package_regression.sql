-- V20.33: a Full Package taken step by step or all at once, its reference, and results that open course by course (122). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000033' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.st(v jsonb, c text) returns text language sql as $$ select x->>'state' from jsonb_array_elements(v->'courses') x where x->>'code' = c $$;
create function pg_temp.later(n int) returns text language sql security definer as $$ select coalesce(string_agg(course_code, ',' order by course_code), '') from public.application_courses where application_id = pg_temp.id('c', n) and taking = 'later' $$;
create function pg_temp.give(n int, c text, t int[]) returns void language sql security definer as $$
  insert into public.exam_results(application_id, course_code, attendance, ca, exams, grading_model) values (pg_temp.id('c', n), c, t[1], t[2], t[3], 'attendance_ca_exams_40_30_30');
  update public.exam_results set approved_at = now(), approved_by = pg_temp.id('a', 2) where application_id = pg_temp.id('c', n) and course_code = c;
  update public.exam_results set published_at = now() where application_id = pg_temp.id('c', n) and course_code = c; $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2033.test' from generate_series(1, 9) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Ada Admin','u1@v2033.test','administrator','approved'), (pg_temp.id('a',2),'Cole Coordinator','u2@v2033.test','academic','approved'),
  (pg_temp.id('a',3),'Fin Finance','u3@v2033.test','finance','approved'), (pg_temp.id('a',4),'Tom Tutor','u4@v2033.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn, in_full_package, is_active, workflow_status) values ('V33R1','V33 Revit','Beginner',1000,true,true,'published'), ('V33R2','V33 Revit Intermediate','Intermediate',2000,true,true,'published'), ('V33R3','V33 Revit','Professional',3000,true,true,'published'),
  ('V33C2','V33 CAD','Intermediate',2500,true,true,'published'), ('V33G3','V33 Graphics','Professional',2600,true,true,'published');
insert into public.lecturer_courses(lecturer_id, course_code) select id, x from public.lecturers, unnest(array['V33R1','V33R2']) x where user_id = pg_temp.id('a',4);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V33 first',2042,1,now()-interval '90 days',now()-interval '30 days',true), (pg_temp.id('b',2),'V33 second',2042,5,now()-interval '5 days',now()+interval '20 days',true), (pg_temp.id('b',3),'V33 third',2042,9,now()+interval '90 days',now()+interval '120 days',true);
update public.intakes set is_active = false where label not like 'V33%';
insert into public.applications(id, user_id, intake_id, status, total_ngn, package_code, form_data) select pg_temp.id('c', n), pg_temp.id('a', n + 4), pg_temp.id('b',1), 'submitted', 100000, case when n < 4 then 'FULL' end, jsonb_build_object('firstName','Student','surname','No'||n) from generate_series(1, 4) n;
insert into public.application_courses(application_id, course_code, fee_ngn) values (pg_temp.id('c',1),'V33R3',0),(pg_temp.id('c',1),'V33R1',0),(pg_temp.id('c',1),'V33R2',0), (pg_temp.id('c',2),'V33R1',0),(pg_temp.id('c',2),'V33C2',0),(pg_temp.id('c',2),'V33G3',0),
  (pg_temp.id('c',3),'V33R1',0),(pg_temp.id('c',3),'V33R2',0),(pg_temp.id('c',3),'V33G3',0), (pg_temp.id('c',4),'V33R1',1000),(pg_temp.id('c',4),'V33R2',2000);

-- ---------- the plan works itself out ----------
insert into r select 'one course at rising levels: only the first is taken now', pg_temp.later(1) = 'V33R2,V33R3';
insert into r select 'three different courses: all in one intake', pg_temp.later(2) = '';
insert into r select 'a mix: the levels wait, the rest is taken now', pg_temp.later(3) = 'V33R2';
insert into r select 'without a package every course is taken now', pg_temp.later(4) = '';
insert into r select 'no reference before admission', not exists (select 1 from public.package_passes where application_id = pg_temp.id('c',1));
update public.applications set admission_decision = 'approved', status = 'approved', reviewed_at = now(), student_id = 'V33-' || right(id::text, 1) where id in (select pg_temp.id('c', n) from generate_series(1,4) n);
insert into r select 'admission issues one reference to package students only', count(*) = 3 and bool_and(reference ~ '^PKG-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$') from public.package_passes where application_id in (select pg_temp.id('c', n) from generate_series(1,4) n);
insert into public.applications(id, user_id, intake_id, status, total_ngn, form_data) values (pg_temp.id('c',5), pg_temp.id('a',9), pg_temp.id('b',1), 'pending_payment', 100000, '{}');
select public.replace_application_courses(pg_temp.id('c',5), '[{"course_code":"V33R1","fee_ngn":0},{"course_code":"V33R2","fee_ngn":0}]');
update public.applications set package_code = 'FULL' where id = pg_temp.id('c',5);
insert into r select 'the plan follows when the package is set after the courses', pg_temp.later(5) = 'V33R2';
update public.applications set package_code = null where id = pg_temp.id('c',5);
insert into r select 'and is undone when the package is dropped', pg_temp.later(5) = '' and not exists (select 1 from public.application_courses where application_id = pg_temp.id('c',5) and (deferred or in_package));

-- ---------- marking leaves later courses out ----------
select pg_temp.be(2); set local role authenticated;
create temp table ov as select public.results_overview(null, null) x;
insert into r select 'the results list has only the courses taken now', count(*) filter (where e->>'student_id' = 'V33-1') = 1 and bool_or((e->>'package')::boolean) from ov, jsonb_array_elements(x->'rows') e where e->>'student_id' like 'V33-%';
insert into r select 'and names what is kept for later, and what it waits for', count(*) = 2 and bool_and(e->>'waits_for' = 'V33R1') from ov, jsonb_array_elements(x->'later') e where e->>'student_id' = 'V33-1';
insert into r select 'the upload says why a later course is refused', public.results_import('[{"student_id":"V33-1","course_code":"V33R2","attendance":"5"}]')::text like '%takes this course in a later intake%'; reset role;
select pg_temp.be(4); set local role authenticated;
insert into r select 'the tutor list too', count(*) = 1 and bool_and((e->>'package')::boolean) from jsonb_array_elements(public.tutor_roster()) e where e->>'student_id' = 'V33-1';
insert into r select 'marks cannot be saved on a later course', pg_temp.try(format('select public.tutor_save_result(%L, ''V33R2'', 10, 10, 10)', pg_temp.id('c',1))) like 'P0001%';

-- ---------- who may plan ----------
insert into r select 'the tutor sees the whole package, and may plan only the courses they teach', jsonb_array_length(x->'courses') = 3 and x->'can'->'courses' = '["V33R1", "V33R2"]' and not (x->'can'->>'override')::boolean from (select public.package_plan(pg_temp.id('c',1)) x) q;
insert into r select 'a tutor cannot skip the pass rule, or plan another course', pg_temp.try(format('select public.package_plan_set(%L, ''V33R2'', ''now'', null, ''Knows the work'')', pg_temp.id('c',1))) like '42501%must be passed first%' and pg_temp.try(format('select public.package_plan_set(%L, ''V33R3'', ''next'')', pg_temp.id('c',1))) like '42501%';
insert into r select 'a tutor moves a course to a chosen intake, and back', pg_temp.st(public.package_plan_set(pg_temp.id('c',2), 'V33R1', 'intake', pg_temp.id('b',3)), 'V33R1') = 'ready' and pg_temp.st(public.package_plan_set(pg_temp.id('c',2), 'V33R1', 'now'), 'V33R1') = 'now'; reset role;
insert into r select 'back into the intake of the other courses', intake_id is null and not deferred and plan_by = 'staff' from public.application_courses where application_id = pg_temp.id('c',2) and course_code = 'V33R1';
select pg_temp.be(3); set local role authenticated;
insert into r select 'finance can neither see nor plan it', pg_temp.try(format('select public.package_plan(%L)', pg_temp.id('c',1))) like '42501%' and pg_temp.try(format('select public.package_plan_set(%L, ''V33R1'', ''next'')', pg_temp.id('c',1))) like '42501%'; reset role;
select pg_temp.be(5); set local role authenticated;
insert into r select 'nor can a student', pg_temp.try(format('select public.package_plan(%L)', pg_temp.id('c',1))) like '42501%' and pg_temp.try('select * from public.package_passes') like '42501%' and pg_temp.try('update public.application_courses set taking = ''now'', deferred = false') <> 'zz'; reset role;
insert into r select 'and a direct change does nothing', pg_temp.later(1) = 'V33R2,V33R3';
select pg_temp.be(2); set local role authenticated;
insert into r select 'the coordinator needs a reason to skip the pass rule', pg_temp.try(format('select public.package_plan_set(%L, ''V33R2'', ''now'')', pg_temp.id('c',3))) like '22023%not passed yet%';
insert into r select 'and with one the student goes on', pg_temp.st(public.package_plan_set(pg_temp.id('c',3), 'V33R2', 'now', null, 'Has three years of work experience'), 'V33R2') = 'now'; reset role;
insert into r select 'the reason is logged', count(*) = 1 from public.audit_log where action = 'package_plan_changed' and note like '%three years%';
insert into public.exam_results(application_id, course_code, attendance, grading_model) values (pg_temp.id('c',3), 'V33G3', 9, 'attendance_ca_exams_40_30_30');
select pg_temp.be(1); set local role authenticated;
insert into r select 'a course with marks cannot be put off', pg_temp.try(format('select public.package_plan_set(%L, ''V33G3'', ''next'')', pg_temp.id('c',3))) like '22023%already has marks%'; reset role;

-- ---------- the result opens with the first course ----------
select pg_temp.be(5); set local role authenticated;
insert into r select 'nothing is published yet: what is recorded, and what comes later', x->>'state' = 'held' and x->>'total' = '3' and x->'courses'->0->>'when' = 'now' from (select public.my_full_result() x) q; reset role;
select pg_temp.give(1, 'V33R1', array[36, 20, 25]);
select pg_temp.be(5); set local role authenticated;
create temp table fr as select public.my_full_result() x;
insert into r select 'one published course opens the slip', x->>'state' = 'ready' and not (x->>'complete')::boolean and x->>'published' = '1' and x->>'total' = '3' and jsonb_array_length(x->'courses') = 1 and (x->>'average')::numeric = (x->'courses'->0->>'total')::numeric from fr;
insert into r select 'and says what is left', jsonb_array_length(x->'left') = 2 and x->'left'->0->>'code' = 'V33R2' and x->'left'->0->>'when' = 'later' and x->'left'->0->'waits_for' = 'null' and x->'left'->1->>'waits_for' like 'V33 Revit Intermediate%' from fr;
insert into r select 'no mark of an unfinished course is given', (x->'left')::text not like '%total%' from fr;
insert into r select 'passing opens the next level only', pg_temp.st(x, 'V33R1') = 'passed' and pg_temp.st(x, 'V33R2') = 'ready' and pg_temp.st(x, 'V33R3') = 'locked' and x->>'passed' = '1' and (x->>'steps')::boolean from (select public.my_package() x) q; reset role;
insert into r select 'the student is told', count(*) = 1 from public.student_notifications where user_id = pg_temp.id('a',5) and title = 'The next course of your package is open';

-- ---------- the package reference ----------
create temp table ref as select reference from public.package_passes where application_id = pg_temp.id('c',1); grant select on ref to authenticated;
select pg_temp.be(5); set local role authenticated;
insert into r select 'a wrong reference, a locked course and a closed intake are refused', pg_temp.try(format('select public.package_add_course(%L, ''V33R2'', ''PKG-0000-0000'', %L)', pg_temp.id('c',1), pg_temp.id('b',2))) like '22023 This is not your%'
  and pg_temp.try(format('select public.package_add_course(%L, ''V33R3'', %L, %L)', pg_temp.id('c',1), (select reference from ref), pg_temp.id('b',2))) like '22023 This opens after%'
  and pg_temp.try(format('select public.package_add_course(%L, ''V33R2'', %L, %L)', pg_temp.id('c',1), (select reference from ref), pg_temp.id('b',1))) like '22023 Choose an intake%'
  and pg_temp.try(format('select public.package_add_course(%L, ''V33R2'', %L, %L)', pg_temp.id('c',1), (select reference from ref), pg_temp.id('b',3))) like '22023 Choose an intake%';
insert into r select 'the right one adds the course, however it is typed', pg_temp.st(public.package_add_course(pg_temp.id('c',1), 'V33R2', lower(replace(reference, '-', ' ')), pg_temp.id('b',2)), 'V33R2') = 'now' from ref;
insert into r select 'once', pg_temp.try(format('select public.package_add_course(%L, ''V33R2'', %L, %L)', pg_temp.id('c',1), (select reference from ref), pg_temp.id('b',2))) like '22023 You are already%'; reset role;
select pg_temp.be(6); set local role authenticated;
insert into r select 'nobody else can use it', pg_temp.try(format('select public.package_add_course(%L, ''V33R3'', %L, %L)', pg_temp.id('c',1), (select reference from ref), pg_temp.id('b',2))) like '42501%'; reset role;
insert into r select 'no fee, no new application, the same student ID', count(*) = 1 and max(total_ngn) = 100000 and max(student_id) = 'V33-1' from public.applications where user_id = pg_temp.id('a',5);

-- ---------- the course follows its own intake ----------
insert into public.lectures(id, lecturer_id, course_code, title, held_at, intake_id) select pg_temp.id('e', n), id, 'V33R2', 'V33 class ' || n, now(), pg_temp.id('b', n) from public.lecturers, generate_series(1, 2) n where user_id = pg_temp.id('a',4);
insert into r select 'the register of the new intake has the student, the old one does not', exists (select 1 from public.lecture_student_ids(pg_temp.id('e',2)) x where x = pg_temp.id('c',1)) and not exists (select 1 from public.lecture_student_ids(pg_temp.id('e',1)) x where x = pg_temp.id('c',1));
select pg_temp.be(2); set local role authenticated;
insert into r select 'the results list shows and filters by that intake', count(*) = 1 and bool_and(e->>'intake_label' = 'V33 second' and e->>'course_code' = 'V33R2') from jsonb_array_elements(public.results_overview(pg_temp.id('b',2), null)->'rows') e; reset role;
insert into r select 'an intake in use says so', public.intake_use(pg_temp.id('b',2)) ? 'package courses';

-- ---------- not passed: repeat ----------
select pg_temp.give(1, 'V33R2', array[2, 3, 4]);
select pg_temp.be(5); set local role authenticated;
insert into r select 'a course not passed keeps the next level closed', pg_temp.st(x, 'V33R2') = 'failed' and pg_temp.st(x, 'V33R3') = 'locked' from (select public.my_package() x) q;
create temp table req as select * from public.request_course_addition(pg_temp.id('c',1), 'V33R2'); grant select on req to authenticated;
insert into r select 'it is repeated for the fee of that course', repeat and fee_ngn = 2000 and status = 'pending_payment' from req;
insert into r select 'a passed course cannot be repeated', pg_temp.try(format('select public.request_course_addition(%L, ''V33R1'')', pg_temp.id('c',1))) like 'P0001%'; reset role;
insert into public.payments(id, application_id, reference, expected_ngn, paid_ngn, paid_at, verified_at) values (pg_temp.id('f',1), pg_temp.id('c',1), 'V33-REPEAT', 2000, 2000, now(), now());
update public.course_additions set status = 'approval_pending', payment_id = pg_temp.id('f',1) where id = (select id from req);
select pg_temp.be(2); set local role authenticated;
select public.admin_review_addition((select id from req), 'approved', null); reset role;
insert into r select 'approval starts it again, keeps the old result on file and adds the fee', (select count(*) from public.exam_results where application_id = pg_temp.id('c',1) and course_code = 'V33R2') = 0 and (select count(*) from public.exam_result_history where application_id = pg_temp.id('c',1)) = 1
  and (select total_ngn from public.applications where id = pg_temp.id('c',1)) = 102000 and (select repeat_from is not null and taking = 'now' from public.application_courses where application_id = pg_temp.id('c',1) and course_code = 'V33R2');

-- ---------- documents ----------
select pg_temp.be(2); set local role authenticated;
insert into r select 'a statement may hold the published courses; the certificate needs the whole package', (public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'result_statement')->>'eligible')::boolean and not (public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'certificate')->>'eligible')::boolean; reset role;
select pg_temp.give(1, 'V33R2', array[38, 25, 25]); update public.application_courses set taking = 'now', deferred = false where application_id = pg_temp.id('c',1);
select pg_temp.be(2); set local role authenticated;
insert into r select 'still not after two of three', (public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'certificate')->>'required_courses')::int = 3 and not (public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'certificate')->>'eligible')::boolean; reset role;
select pg_temp.give(1, 'V33R3', array[38, 25, 25]);
select pg_temp.be(2); set local role authenticated;
insert into r select 'and given when all are passed', (public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'certificate')->>'eligible')::boolean; reset role;
select pg_temp.be(5); set local role authenticated;
insert into r select 'the full result is then complete', (x->>'complete')::boolean and jsonb_array_length(x->'left') = 0 and x->>'published' = '3' from (select public.my_full_result() x) q; reset role;

-- ---------- how long the package lasts ----------
select pg_temp.be(2); set local role authenticated;
insert into r select 'only an administrator sets how long it lasts', pg_temp.try('select public.package_months_save(12)') like '42501%'; reset role;
select pg_temp.be(1); set local role authenticated;
insert into r select 'within limits', pg_temp.try('select public.package_months_save(2)') like '22023%' and pg_temp.try('select public.package_months_save(12)') = 'ok';
insert into r select 'and it is used at once', public.portal_rules_get()->>'package_months' = '12'; reset role;
update public.package_passes set issued_at = now() - interval '13 months' where application_id = pg_temp.id('c',2);
update public.application_courses set taking = 'later', deferred = true where application_id = pg_temp.id('c',2) and course_code = 'V33C2';
select pg_temp.be(6); set local role authenticated;
insert into r select 'an expired package is refused', pg_temp.try(format('select public.package_add_course(%L, ''V33C2'', %L, %L)', pg_temp.id('c',2), public.my_package()->>'reference', pg_temp.id('b',2))) like '22023 Your package has expired%' and (public.my_package()->>'expired')::boolean; reset role;
set local role anon;
insert into r select 'visitors get nothing', pg_temp.try('select public.my_package()') like '42501%' and pg_temp.try(format('select public.package_plan(%L)', pg_temp.id('c',1))) like '42501%' and pg_temp.try(format('select public.package_view(%L)', pg_temp.id('c',1))) like '42501%'; reset role;

select case when ok then 'PASS' else 'FAIL' end as result, name from r;
do $$ declare n int; w text; begin select count(*), string_agg(name, '; ') into n, w from r where ok is not true; if n > 0 then raise exception '% check(s) failed: %', n, w; end if; raise notice 'V20.33: % checks passed', (select count(*) from r); end $$;
rollback;
