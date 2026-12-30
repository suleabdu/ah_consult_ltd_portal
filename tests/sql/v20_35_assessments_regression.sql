-- V20.35: assessments chosen by the administrator, for every intake or for one (124). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000035' || p)::uuid $$;
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(p)::text, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(p), 'role', 'authenticated')::text, true) $$;
insert into auth.users(id, email) select pg_temp.id(x), 'u' || x || '@v2035.test' from unnest(array['a1','a2','a3','a4','a5']) x;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','ua1@v2035.test','administrator','approved'), (pg_temp.id('a2'),'Tutor','ua2@v2035.test','tutor','approved'), (pg_temp.id('a4'),'Coordinator','ua4@v2035.test','academic','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2035A','Alpha','V2035',1000), ('V2035B','Beta','V2035',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2035 old',2039,1,now() - interval '30 days',now() - interval '1 day',false), (pg_temp.id('b2'),'V2035 new',2039,2,now() - interval '3 days',now() - interval '1 day',false), (pg_temp.id('b3'),'V2035 next',2039,3,now() - interval '2 days',now() - interval '1 day',false);
update public.lecturers set user_id = pg_temp.id('a2'), is_active = true where email = 'ua2@v2035.test';
insert into public.lecturer_courses(lecturer_id, course_code) select id, x from public.lecturers, unnest(array['V2035A','V2035B']) x where email = 'ua2@v2035.test';
insert into public.applications(id, user_id, intake_id, status, total_ngn, form_data, admission_decision, student_id) values
  (pg_temp.id('d1'),pg_temp.id('a3'),pg_temp.id('b1'),'paid',2000,'{"surname":"One","firstName":"Ada"}','approved','V2035-1'), (pg_temp.id('d2'),pg_temp.id('a5'),pg_temp.id('b2'),'paid',2000,'{"surname":"Two","firstName":"Ben"}','approved','V2035-2');
insert into public.application_courses(application_id, course_code, fee_ngn) select pg_temp.id(d), c, 1000 from unnest(array['d1','d2']) d, unnest(array['V2035A','V2035B']) c;
create function pg_temp.res(d text, c text) returns public.exam_results language sql as $$ select e from public.exam_results e where application_id = pg_temp.id(d) and course_code = c $$;
create function pg_temp.rules(p text) returns jsonb language sql as $$ select jsonb_build_object('parts', p::jsonb, 'bands', '[{"name":"Distinction","min":70,"pass":true},{"name":"Credit","min":60,"pass":true},{"name":"Pass","min":50,"pass":true},{"name":"Fail","min":0,"pass":false}]'::jsonb) $$;
create temp table p(k text, v text);
insert into p values ('usual', '[{"key":"attendance","label":"Attendance","max":40},{"key":"ca","label":"CA","max":30},{"key":"exams","label":"Exams","max":30}]'),
  ('five', '[{"key":"attendance","label":"Attendance","max":10},{"label":"Assignment","max":10},{"key":"ca","label":"CA","max":20},{"label":"Project","max":20},{"key":"exams","label":"Exams","max":40}]'),
  ('noatt', '[{"key":"ca","label":"Test","max":40},{"key":"exams","label":"Exams","max":60}]');
create function pg_temp.p(x text) returns jsonb language sql as $$ select pg_temp.rules(v) from pg_temp.p where k = x $$;

-- who, and what is allowed
select pg_temp.act('a2'); select public.tutor_save_result(pg_temp.id('d1'),'V2035A',36,24,21);
insert into r select 'the usual three still make a total and a grade', (pg_temp.res('d1','V2035A')).total = 81 and (pg_temp.res('d1','V2035A')).band = 'Distinction' and (pg_temp.res('d1','V2035A')).extra = '{}';
insert into r select 'only an administrator changes assessments', pg_temp.try('select public.grading_save(pg_temp.p(''five''), true)') like '42501%';
select pg_temp.act('a4'); insert into r select 'not the academic coordinator either', pg_temp.try('select public.grading_save(pg_temp.p(''five''), true, pg_temp.id(''b2''))') like '42501%';
insert into r select 'the tables and helpers are closed to pages', not has_table_privilege('authenticated','public.grading_intakes','select') and not has_table_privilege('anon','public.grading_intakes','select') and not has_function_privilege('authenticated','public.grading_current(uuid)','execute') and not has_function_privilege('anon','public.grading_save(jsonb,boolean,uuid)','execute') and not has_function_privilege('anon','public.results_save(uuid,text,integer,integer,integer,text,integer,jsonb)','execute') and not has_function_privilege('anon','public.tutor_save_result(uuid,text,integer,integer,integer,integer,jsonb)','execute');
select pg_temp.act('a1');
insert into r select 'the exam mark always has a place', pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"key":"ca","label":"CA","max":100}]'))$q$) like '%Keep the Exams assessment%';
insert into r select 'at most six, named once, with a limit, adding up to 100', pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"A","max":10},{"label":"B","max":10},{"label":"C","max":10},{"label":"D","max":10},{"label":"E","max":10},{"label":"F","max":10},{"key":"exams","label":"Exams","max":40}]'))$q$) like '%between 1 and 6%'
  and pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"Project","max":30},{"label":"project","max":30},{"key":"exams","label":"Exams","max":40}]'))$q$) like '%there twice%'
  and pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"Project","max":0},{"key":"exams","label":"Exams","max":100}]'))$q$) like '%at least 1%'
  and pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"Project","max":10},{"key":"exams","label":"Exams","max":80}]'))$q$) like '%add up to 90%'
  and pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"<b>","max":10},{"key":"exams","label":"Exams","max":90}]'))$q$) like '%needs a name%'
  and pg_temp.try($q$select public.grading_save(pg_temp.rules('[{"label":"Total","max":10},{"key":"exams","label":"Exams","max":90}]'))$q$) like '%name of a column%';
insert into r select 'an intake with marks keeps its assessments', pg_temp.try('select public.grading_save(pg_temp.p(''five''), true, pg_temp.id(''b1''))') like '%Marks are already entered in V2035 old%';
insert into r select 'the page is told which intakes those are', public.grading_rules()->'scored' ? pg_temp.id('b1')::text and not public.grading_rules()->'scored' ? pg_temp.id('b2')::text;

-- one intake
insert into r select 'the check saves nothing', j->>'assessments_changed' = 'true' and j->>'saved' = 'false' and not exists (select 1 from public.grading_intakes) from (select public.grading_save(pg_temp.p('five'), false, pg_temp.id('b2')) j) x;
select public.grading_save(pg_temp.p('five'), true, pg_temp.id('b2'));
insert into r select 'an intake without marks can have its own', public.grading_current(pg_temp.id('b2')) <> public.grading_current() and public.grading_current(pg_temp.id('b1')) = public.grading_current() and (select array_agg(x->>'key' order by o) from public.grading_schemes s, jsonb_array_elements(s.parts) with ordinality z(x, o) where s.id = public.grading_current(pg_temp.id('b2'))) = array['attendance','assignment','ca','project','exams'];
insert into r select 'the change is in the activity log with the intake', exists (select 1 from public.audit_log where action = 'grading_rules_changed' and note like 'V2035 new: Limits 40/30/30 to 10/10/20/20/40%');
select pg_temp.act('a2');
insert into r select 'the tutor list says which rules a new mark uses', (select (x->>'rules')::int from jsonb_array_elements(public.tutor_roster()) x where x->>'student_id' = 'V2035-2' and x->>'course_code' = 'V2035A') = public.grading_current(pg_temp.id('b2'));
select public.tutor_save_result(pg_temp.id('d2'),'V2035A',8,15,30,null,'{"assignment":7}');
insert into r select 'an added mark is kept and the total waits for the rest', (pg_temp.res('d2','V2035A')).extra = '{"assignment":7}' and (pg_temp.res('d2','V2035A')).total is null and (pg_temp.res('d2','V2035A')).band is null;
insert into r select 'every limit is checked', pg_temp.try($q$select public.tutor_save_result(pg_temp.id('d2'),'V2035A',8,15,30,null,'{"assignment":11}')$q$) like '%Attendance 0-10, Assignment 0-10, CA 0-20, Project 0-20 and Exams 0-40%' and pg_temp.try($q$select public.tutor_save_result(pg_temp.id('d2'),'V2035A',8,15,30,null,'{"assignment":"x"}')$q$) like '22023%';
select public.tutor_save_result(pg_temp.id('d2'),'V2035A',8,15,31);
insert into r select 'a page from before the update leaves added marks alone', (pg_temp.res('d2','V2035A')).extra = '{"assignment":7}' and (pg_temp.res('d2','V2035A')).exams = 31;
select pg_temp.act('a4');
insert into r select 'an unfinished result is not approved or published, and says what is missing', public.results_approve(array[(pg_temp.res('d2','V2035A')).id]) = 0 and pg_temp.try($q$select public.publish_result((pg_temp.res('d2','V2035A')).id)$q$) like '%before this result can be published: Project.%';
select public.results_save(pg_temp.id('d2'),'V2035A',8,15,31,'Checked',null,'{"assignment":7,"project":18,"other":50}');
insert into r select 'all five make the total; an unknown mark is dropped', (pg_temp.res('d2','V2035A')).total = 79 and (pg_temp.res('d2','V2035A')).band = 'Distinction' and (pg_temp.res('d2','V2035A')).extra = '{"assignment":7,"project":18}';
insert into r select 'only added marks can be entered first', pg_temp.try($q$select public.results_save(pg_temp.id('d2'),'V2035B',null,null,null,null,null,'{"project":12}')$q$) = 'ok' and pg_temp.try($q$select public.results_save(pg_temp.id('d2'),'V2035B',null,null,null,null,null,'{"project":null}')$q$) like '%at least one mark%';
insert into r select 'Course results carries the added marks and the rules', x->'extra'->>'project' = '18' and (x->>'rules')::int = public.grading_current(pg_temp.id('b2')) from jsonb_array_elements(public.results_overview(pg_temp.id('b2'))->'rows') x where x->>'course_code' = 'V2035A';
select public.results_approve(array[(pg_temp.res('d2','V2035A')).id]);
select public.results_save(pg_temp.id('d2'),'V2035A',8,15,31,null,null,'{"assignment":7,"project":17}');
insert into r select 'changing an added mark withdraws the approval', (pg_temp.res('d2','V2035A')).approved_at is null;

-- uploads
create function pg_temp.up(j text, s boolean default false) returns jsonb language sql as $$ select public.results_import(j::jsonb, s)->'rows'->0 $$;
insert into r select 'an upload names each assessment', pg_temp.up('[{"row":2,"student_id":"V2035-2","course_code":"V2035B","attendance":"9","ca":"","exams":"","extra":{"project":"21"}}]')->>'message' like 'Project must be a whole number from 0 to 20%';
insert into r select 'an empty cell keeps the saved mark', j->>'state' = 'change' and j->'marks' = '[9,6,null,12,null]' and j->>'missing' = 'CA, Exams' and j->'before'->'marks' = '[null,null,null,12,null]' from (select pg_temp.up('[{"row":2,"student_id":"V2035-2","course_code":"V2035B","attendance":"9","extra":{"assignment":"5.5","project":""}}]', true) j) x;
insert into r select 'and is saved', (pg_temp.res('d2','V2035B')).extra = '{"assignment":6,"project":12}' and (pg_temp.res('d2','V2035B')).attendance = 9;
insert into r select 'the template of another intake is refused', pg_temp.up(jsonb_build_array(jsonb_build_object('row',2,'student_id','V2035-2','course_code','V2035B','attendance','9','rules',public.grading_current()))::text)->>'message' like '%other assessments (Attendance 0-10,%download its template%';
select pg_temp.act('a2');
insert into r select 'a tutor upload keeps and adds marks', (public.tutor_bulk_save_results(jsonb_build_array(jsonb_build_object('application_id',pg_temp.id('d2'),'course_code','V2035B','ca',14,'extra','{"assignment":8,"project":null}'::jsonb)))->>'saved')::int = 1 and (pg_temp.res('d2','V2035B')).extra = '{"assignment":8,"project":12}' and (pg_temp.res('d2','V2035B')).ca = 14;

-- moving and clearing
select public.results_clear(pg_temp.id('d2'),'V2035A','Entered by mistake');
select public.results_move(pg_temp.id('d2'),'V2035B','V2035A','Wrong course chosen');
insert into r select 'marks move with the added ones', (pg_temp.res('d2','V2035A')).extra = '{"assignment":8,"project":12}' and (pg_temp.res('d2','V2035B')).id is null;

-- renaming and limits, and the standard set
select pg_temp.act('a1');
select public.grading_save(pg_temp.rules('[{"key":"attendance","label":"Attendance","max":10},{"key":"assignment","label":"Homework","max":20},{"key":"ca","label":"CA","max":20},{"key":"project","label":"Project","max":10},{"key":"exams","label":"Exams","max":40}]'), true, pg_temp.id('b2'));
insert into r select 'with marks in, names and limits still change, in proportion', (pg_temp.res('d2','V2035A')).extra = '{"assignment":16,"project":6}' and (pg_temp.res('d2','V2035A')).ca = 14 and public.grading_limits(public.grading_current(pg_temp.id('b2'))) = 'Attendance 0-10, Homework 0-20, CA 0-20, Project 0-10 and Exams 0-40';
insert into r select 'the intake that uses the standard rules did not move', (pg_temp.res('d1','V2035A')).attendance = 36 and (pg_temp.res('d1','V2035A')).scheme_id = public.grading_current();
create temp table std as select public.grading_current() id, public.grading_save(pg_temp.p('noatt'), true) j;
insert into r select 'new standard assessments leave an intake with marks on its own', j->>'intakes_kept' like '%V2035 old%' and public.grading_current(pg_temp.id('b1')) = std.id and (pg_temp.res('d1','V2035A')).scheme_id = std.id and (pg_temp.res('d1','V2035A')).attendance = 36 from std;
insert into r select 'and every new intake gets them', public.grading_current(pg_temp.id('b3')) = public.grading_current() and public.grading_limits(public.grading_current()) = 'Test 0-40 and Exams 0-60' and (public.grading_rules()->>'attendance')::int = 0 and public.grading_rules()->'intakes' ? pg_temp.id('b1')::text;
update public.applications set intake_id = pg_temp.id('b3') where id = pg_temp.id('d1');
select public.results_save(pg_temp.id('d1'),'V2035B',5,30,50,null,null,null);
insert into r select 'a removed assessment is not needed or kept', (pg_temp.res('d1','V2035B')).attendance is null and (pg_temp.res('d1','V2035B')).total = 80;
insert into r select 'an older page with three limits is refused or keeps the rest', pg_temp.try($q$select public.grading_save(jsonb_build_object('attendance',40,'ca',30,'exams',30,'bands',pg_temp.p('usual')->'bands'), true, pg_temp.id('b2'))$q$) like '%add up to%';

-- the student
select pg_temp.act('a4'); select public.results_save(pg_temp.id('d2'),'V2035A',9,14,30,null,null,'{"assignment":16,"project":6}'); select public.results_approve(array[(pg_temp.res('d2','V2035A')).id]); select public.results_publish(array[(pg_temp.res('d2','V2035A')).id]);
select pg_temp.act('a5');
insert into r select 'the slip has every assessment of the course', c->'parts'->1->>'label' = 'Homework' and c->'extra'->>'assignment' = '16' and c->>'total' = '75' and l->'progress'->'parts'->3 = '{"label":"Project","done":false}' from (select j->'courses'->0 c, j->'left'->0 l from (select public.my_full_result() j) x) y;
select pg_temp.act('a1');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.35 assessment checks failed'; end if; end $$;
rollback;
