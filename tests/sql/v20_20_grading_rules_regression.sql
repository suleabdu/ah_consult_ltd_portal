-- V20.20: score limits and grades set by the administrator (109). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000020' || p)::uuid $$;
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(p)::text, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(p), 'role', 'authenticated')::text, true) $$;
insert into auth.users(id, email) select pg_temp.id(x), 'u' || x || '@v2020.test' from unnest(array['a1','a2','a3','a4']) x;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','ua1@v2020.test','administrator','approved'), (pg_temp.id('a2'),'Tutor','ua2@v2020.test','tutor','approved'), (pg_temp.id('a4'),'Coordinator','ua4@v2020.test','academic','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2020A','Alpha','V2020',1000), ('V2020B','Beta','V2020',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2020',2038,1,now() - interval '3 days',now() - interval '1 day',false);
update public.lecturers set user_id = pg_temp.id('a2'), is_active = true where email = 'ua2@v2020.test';
insert into public.lecturer_courses(lecturer_id, course_code) select id, x from public.lecturers, unnest(array['V2020A','V2020B']) x where email = 'ua2@v2020.test';
insert into public.applications(id, user_id, intake_id, status, total_ngn, form_data, admission_decision, student_id) values (pg_temp.id('d1'),pg_temp.id('a3'),pg_temp.id('b1'),'paid',2000,'{"surname":"One","firstName":"Ada"}','approved','V2020-1');
insert into public.application_courses(application_id, course_code, fee_ngn) values (pg_temp.id('d1'),'V2020A',1000), (pg_temp.id('d1'),'V2020B',1000);
create function pg_temp.res(c text) returns public.exam_results language sql as $$ select e from public.exam_results e where application_id = pg_temp.id('d1') and course_code = c $$;
create function pg_temp.rules(a int, c int, e int, b text default '[{"name":"A","min":80,"pass":true},{"name":"B","min":60,"pass":true},{"name":"E","min":45,"pass":true},{"name":"F","min":0,"pass":false}]') returns jsonb language sql as $$ select jsonb_build_object('attendance', a, 'ca', c, 'exams', e, 'bands', b::jsonb) $$;

select pg_temp.act('a2');
insert into r select 'to begin with the rules are 40/30/30 with the four known grades', j->>'attendance' = '40' and j->'bands'->0->>'name' = 'Distinction' and jsonb_array_length(j->'bands') = 4 from (select public.grading_rules() j) x;
select public.tutor_save_result(pg_temp.id('d1'),'V2020A',36,24,21); select public.tutor_save_result(pg_temp.id('d1'),'V2020B',30,20,null);
insert into r select 'the grade is worked out from the rules', (pg_temp.res('V2020A')).band = 'Distinction' and (pg_temp.res('V2020A')).total = 81 and (pg_temp.res('V2020B')).band is null;
insert into r select 'a mark above its limit is refused', pg_temp.try('select public.tutor_save_result(pg_temp.id(''d1''),''V2020B'',41,20,null)') like '%Attendance 0-40, CA 0-30 and Exams 0-30%';
insert into r select 'a tutor cannot change the rules', pg_temp.try('select public.grading_save(pg_temp.rules(20,30,50), true)') like '42501%';
select pg_temp.act('a4'); insert into r select 'nor can the academic coordinator', pg_temp.try('select public.grading_save(pg_temp.rules(20,30,50), true)') like '42501%';
insert into r select 'nobody signed in can write the table or a grade directly', not has_table_privilege('authenticated','public.grading_schemes','insert') and not has_table_privilege('authenticated','public.grading_schemes','select') and not has_function_privilege('anon','public.grading_rules()','execute');
select pg_temp.act('a1');
insert into r select 'limits must add up to 100', pg_temp.try('select public.grading_save(pg_temp.rules(20,30,40))') like '%add up to 90%';
insert into r select 'each part needs a limit', pg_temp.try('select public.grading_save(pg_temp.rules(0,50,50))') like '%at least 1%';
insert into r select 'grades must fall, end at 0, be named once and pass from the top down',
  pg_temp.try('select public.grading_save(pg_temp.rules(40,30,30,''[{"name":"A","min":50,"pass":true},{"name":"B","min":50},{"name":"F","min":0}]''))') like '%must start lower%'
  and pg_temp.try('select public.grading_save(pg_temp.rules(40,30,30,''[{"name":"A","min":50,"pass":true},{"name":"F","min":10}]''))') like '%must start at 0%'
  and pg_temp.try('select public.grading_save(pg_temp.rules(40,30,30,''[{"name":"A","min":50,"pass":true},{"name":"a","min":0}]''))') like '%there twice%'
  and pg_temp.try('select public.grading_save(pg_temp.rules(40,30,30,''[{"name":"A","min":50},{"name":"F","min":0,"pass":true}]''))') like '%cannot be a pass%'
  and pg_temp.try('select public.grading_save(pg_temp.rules(40,30,30,''[{"name":"<b>","min":50,"pass":true},{"name":"F","min":0}]''))') like '%needs a name%';
select pg_temp.act('a4'); select public.results_approve(array[(pg_temp.res('V2020A')).id]); select public.publish_result((pg_temp.res('V2020A')).id); select pg_temp.act('a1');
insert into r select 'the check says what would change and saves nothing', (j->>'drafts')::int >= 1 and (j->>'marks_converted')::int >= 1 and (j->>'published_kept')::int >= 1 and j->>'saved' = 'false' and public.grading_current() = 1 from (select public.grading_save(pg_temp.rules(20,30,50)) j) x;
create temp table saved as select public.grading_save(pg_temp.rules(20,30,50), true) j;
insert into r select 'saving moves unpublished marks in proportion', (select j->>'saved' = 'true' from saved) and (pg_temp.res('V2020B')).attendance = 15 and (pg_temp.res('V2020B')).ca = 20 and (pg_temp.res('V2020B')).scheme_id = public.grading_current();
insert into r select 'a published result does not change', (pg_temp.res('V2020A')).attendance = 36 and (pg_temp.res('V2020A')).band = 'Distinction' and (pg_temp.res('V2020A')).scheme_id = 1 and public.grading_rules()->'older'->'1'->>'attendance' = '40';
insert into r select 'saving the same rules again does nothing', public.grading_save(pg_temp.rules(20,30,50), true)->>'saved' = 'false';
insert into r select 'the change is in the activity log', count(*) = 1 from public.audit_log where action = 'grading_rules_changed' and note like '%40/30/30 to 20/30/50%';
select pg_temp.act('a2');
insert into r select 'the new limits apply to tutors', pg_temp.try('select public.tutor_save_result(pg_temp.id(''d1''),''V2020B'',21,20,40)') like '%Attendance 0-20, CA 0-30 and Exams 0-50%' and pg_temp.try('select public.tutor_save_result(pg_temp.id(''d1''),''V2020B'',15,20,49)') = 'ok';
insert into r select 'and the new grades', (pg_temp.res('V2020B')).total = 84 and (pg_temp.res('V2020B')).band = 'A';
insert into r select 'a page that still shows the old limits cannot save', pg_temp.try('select public.tutor_save_result(pg_temp.id(''d1''),''V2020B'',15,20,30,1)') like '%limits have changed%';
insert into r select 'the roster says which rules a result uses', bool_or((x->'result'->>'scheme_id')::int = 1) and bool_or((x->'result'->>'scheme_id')::int = public.grading_current()) from jsonb_array_elements(public.tutor_roster()) x;
select pg_temp.act('a1');
insert into r select 'uploads use the new limits', j->'rows'->0->>'state' = 'error' and j->'rows'->0->>'message' like 'Attendance must be a whole number from 0 to 20%' and j->'rows'->1->>'state' = 'change' from (select public.results_import('[{"row":2,"student_id":"V2020-1","course_code":"V2020B","attendance":"30"}]') -> 'rows' -> 0 a, jsonb_build_object('rows', (public.results_import('[{"row":2,"student_id":"V2020-1","course_code":"V2020B","attendance":"30"}]')->'rows') || (public.results_import('[{"row":2,"student_id":"V2020-1","course_code":"V2020B","exams":"50"}]')->'rows')) j) x;
select public.reopen_result_for_correction((pg_temp.res('V2020A')).id, 'Wrong attendance typed');
insert into r select 'a reopened result is corrected under its own limits', public.results_import('[{"row":2,"student_id":"V2020-1","course_code":"V2020A","attendance":"39"}]', true)->'rows'->0->>'state' = 'change' and (pg_temp.res('V2020A')).attendance = 39 and (pg_temp.res('V2020A')).scheme_id = 1;
insert into public.portal_exams(id, title, course_code, intake_id, exam_mode, paper_total, duration_minutes) values (pg_temp.id('e1'),'Paper','V2020B',pg_temp.id('b1'),'paper',50,60);
insert into public.portal_exam_candidates(id, exam_id, user_id, application_id, full_name, email, candidate_ref) values (pg_temp.id('f1'),pg_temp.id('e1'),pg_temp.id('a3'),pg_temp.id('d1'),'One Ada','ua3@v2020.test','V2020-1');
update public.exam_results set exams = null, exams_source = 'manual' where application_id = pg_temp.id('d1') and course_code = 'V2020B';
select public.portal_exam_set_status(pg_temp.id('e1'),'published');
select public.portal_exam_offline_marks(pg_temp.id('e1'), jsonb_build_array(jsonb_build_object('student_id','V2020-1','mark','40')), 'paper', current_date, true);
insert into r select 'an exam mark is turned into the Exams limit', (pg_temp.res('V2020B')).exams = 40 and (pg_temp.res('V2020B')).exams_source = 'exam_portal';
select public.grading_save(pg_temp.rules(30,40,30), true);
insert into r select 'and is worked out again when the limit changes', (pg_temp.res('V2020B')).exams = 24 and (pg_temp.res('V2020B')).ca = 27 and (pg_temp.res('V2020B')).exams_source = 'exam_portal';
insert into r select 'a result cannot pick its own rules or grade', (select band from (select 1) o, lateral (select (pg_temp.res('V2020B')).band) q) is not null and pg_temp.try('update public.exam_results set band = ''A'', scheme_id = 1 where application_id = pg_temp.id(''d1'') and course_code = ''V2020B''') = 'ok' and (pg_temp.res('V2020B')).scheme_id = public.grading_current() and (pg_temp.res('V2020B')).band = public.grading_band(public.grading_current(), (pg_temp.res('V2020B')).total);
select pg_temp.act('a4'); select public.results_approve(array(select id from public.exam_results where application_id = pg_temp.id('d1'))); select public.results_publish(array(select id from public.exam_results where application_id = pg_temp.id('d1')));
select pg_temp.act('a3');
insert into r select 'the full result shows the limits, grades and key in use', j->>'state' = 'ready' and j->>'grade' = public.grading_band(public.grading_current(), (j->>'average')::numeric) and j->'bands'->0->>'name' = 'A' and (j->'courses'->1->'limits'->>'ca')::int = 40 from (select public.my_full_result() j) x;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.20 checks failed'; end if; end $$;
rollback;
