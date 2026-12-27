-- V20.18: the question bank and random question sets (107). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\ir as_student.sql
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000018a' || n u) x $$;
create function pg_temp.nobody() returns void language sql as $$ select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000018' || p)::uuid $$;
insert into auth.users(id, email) select pg_temp.id('a' || n), 'u' || n || '@v2018.test' from generate_series(1, 3) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','u1@v2018.test','administrator','approved'), (pg_temp.id('a2'),'Tutor','u2@v2018.test','tutor','approved'), (pg_temp.id('a3'),'Other','u3@v2018.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2018A','Revit','V2018',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2018A' from public.lecturers where user_id = pg_temp.id('a2');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2018',2037,1,now() - interval '3 days',now() - interval '1 day',false);

-- The bank.
select pg_temp.be(2); set local role authenticated;
insert into public.portal_question_bank(course_code, topic, difficulty, kind, prompt, options, correct, marks) values ('V2018A', '  Walls   and doors ', 'easy', 'single', 'What is a wall?', '["a","b"]', '[1]', 2);
insert into r select 'a course tutor adds to the bank, and the topic is tidied', topic = 'Walls and doors' and created_by = pg_temp.id('a2') from public.portal_question_bank where course_code = 'V2018A';
insert into r select 'the same question is kept once', pg_temp.try('insert into public.portal_question_bank(course_code, kind, prompt, options, correct) values (''V2018A'', ''single'', ''what is a WALL? '', ''["a","b"]'', ''[0]'')') like '23505%';
insert into r select 'answers are checked as in an exam', pg_temp.try('insert into public.portal_question_bank(course_code, kind, prompt, options, correct) values (''V2018A'', ''single'', ''x'', ''["a","b"]'', ''[7]'')') like '%must be one of the options%' and pg_temp.try('insert into public.portal_question_bank(course_code, kind, prompt, options) values (''V2018A'', ''single'', ''x'', ''["a"]'')') like '%at least two options%';
insert into r select 'their pictures sit under the course', public.portal_exam_image_access('bank/V2018A/a.png', true) and not public.portal_exam_image_access('bank/OTHER/a.png', true) and not public.portal_exam_image_access('bank//a.png', false);
select pg_temp.be(3);
insert into r select 'another tutor sees and changes nothing', not exists (select 1 from public.portal_question_bank) and pg_temp.try('insert into public.portal_question_bank(course_code, kind, prompt) values (''V2018A'', ''essay'', ''x'')') like '42501%' and not public.portal_exam_image_access('bank/V2018A/a.png', false);
reset role; set local role anon; insert into r select 'visitors are refused', pg_temp.try('select 1 from public.portal_question_bank') like '42501%' and pg_temp.try('select public.portal_exam_draw_map(gen_random_uuid())') like '42501%'; reset role;

-- An exam: 1 question for everyone, 4 easy walls (2 marks) and 3 hard ones (5 marks).
select pg_temp.be(1);
insert into public.portal_exams(id, title, course_code, intake_id, duration_minutes, all_required, shuffle_questions) values (pg_temp.id('e1'),'Draw','V2018A',pg_temp.id('b1'),60,true,false);
insert into public.portal_exam_questions(id, exam_id, kind, prompt, correct, marks, position, topic, difficulty) select pg_temp.id('f0'), pg_temp.id('e1'), 'true_false', 'All', '[0]'::jsonb, 1, 1, null, null
  union all select pg_temp.id('f' || n), pg_temp.id('e1'), 'true_false', 'Easy ' || n, '[0]'::jsonb, 2, 1 + n, 'Walls', 'easy' from generate_series(1, 4) n union all select pg_temp.id('f' || n), pg_temp.id('e1'), 'true_false', 'Hard ' || n, '[0]'::jsonb, 5, 1 + n, 'walls', 'hard' from generate_series(5, 7) n;
update public.portal_exam_questions set bank_id = (select id from public.portal_question_bank where course_code = 'V2018A') where id = pg_temp.id('f1');
select pg_temp.enrol(pg_temp.id('e1'), 'c' || n || '@v2018.test', 'V2018-' || n) from generate_series(1, 9) n;
insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) select pg_temp.id('d' || n), pg_temp.id('e1'), 'Cand ' || n, 'c' || n || '@v2018.test', 'V2018-' || n from generate_series(1, 9) n;
insert into r select 'without a random set nothing changes', public.portal_exam_max(pg_temp.id('e1')) = 24 and public.portal_exam_question_count(pg_temp.id('e1')) = 8;
create function pg_temp.draw(d text) returns text language sql as $$ select pg_temp.try(format('update public.portal_exams set draw = %L where id = %L', d, pg_temp.id('e1'))) $$;
insert into r select 'a badly formed set is refused', pg_temp.draw('[]') like '23514%' and pg_temp.draw('{"count":1}') like '23514%' and pg_temp.draw('[{"count":0}]') like '23514%' and pg_temp.draw('[{"count":1,"difficulty":"x"}]') like '23514%';
select pg_temp.draw('[{"topic":"Walls","count":3}]');
insert into r select 'unequal marks in one line stop publishing', pg_temp.try('select public.portal_exam_set_status(pg_temp.id(''e1''),''published'')') like '%same marks%';
select pg_temp.draw('[{"topic":"Walls","difficulty":"easy","count":5}]');
insert into r select 'and so do too few questions', pg_temp.try('select public.portal_exam_set_status(pg_temp.id(''e1''),''published'')') like '%5 asked for but only 4 fit%';
select pg_temp.draw('[{"topic":"WALLS","difficulty":"easy","count":2},{"topic":"walls","count":1}]');
insert into r select 'each candidate gets 4 questions and 10 marks', public.portal_exam_max(pg_temp.id('e1')) = 10 and public.portal_exam_question_count(pg_temp.id('e1')) = 4;
insert into r select 'a complete set publishes', pg_temp.try('select public.portal_exam_set_status(pg_temp.id(''e1''),''published'')') = 'ok';
insert into r select 'a published set cannot be broken', pg_temp.draw('[{"count":99}]') like '%99 asked for%' and pg_temp.try('delete from public.portal_exam_questions where difficulty = ''hard'' and exam_id = pg_temp.id(''e1'')') like '%only 0 fit%';
insert into r select 'an exam on paper has no random set', pg_temp.try('update public.portal_exams set exam_mode = ''paper'', paper_total = 5 where id = pg_temp.id(''e1'')') like '23514%';

-- Sitting it.
select pg_temp.nobody();
create temp table p as select n, public.portal_exam_start('c' || n || '@v2018.test', 'V2018-' || n, pg_temp.id('e1'), lpad(n::text, 64, '0'), null, null) j from generate_series(1, 8) n;
insert into r select 'every paper has the common question, two easy and one hard', bool_and((select count(*) = 4 and bool_or(q->>'prompt' = 'All') and count(*) filter (where q->>'prompt' like 'Easy%') = 2 and count(*) filter (where q->>'prompt' like 'Hard%') = 1 from jsonb_array_elements(j->'questions') q)) from p;
insert into r select 'and the sets differ', count(distinct (select string_agg(q->>'id', ',' order by q->>'id') from jsonb_array_elements(j->'questions') q)) > 1 from p;
insert into r select 'a refresh keeps the same questions', (public.portal_exam_start('c1@v2018.test', 'V2018-1', pg_temp.id('e1'), lpad('1', 64, '0'), null, null)->'questions') = (select j->'questions' from p where n = 1);
insert into r select 'the candidate sees 4 questions and 10 marks', x->>'question_count' = '4' and (x->>'total_marks')::numeric = 10 from (select public.portal_exam_candidate_exams('c9@v2018.test','V2018-9')->'exams'->0 x) q;
insert into r select 'required answers count only the drawn questions', pg_temp.try('select public.portal_exam_submit(lpad(''1'', 64, ''0''), ''{}'', false)') like '%ANSWERS_REQUIRED 4%';
create temp table z as select (select jsonb_object_agg(q->>'id', 0) from jsonb_array_elements(j->'questions') q) mine, (select jsonb_object_agg(id, 0) from public.portal_exam_questions where exam_id = pg_temp.id('e1')) every from p where n = 1;
select public.portal_exam_submit(lpad('1', 64, '0'), every, false) from z;
insert into r select 'answers to questions that were not drawn are dropped, and the score is out of 10', a.answers = z.mine and a.final_score = 10 and a.max_score = 10 and not a.needs_marking from public.portal_exam_attempts a, z where a.candidate_id = pg_temp.id('d1');
insert into r select 'the set is locked after the start', pg_temp.draw(null) like '%cannot change after candidates have started%';
select pg_temp.be(1);
insert into r select 'a mark for a question that was not drawn is refused', pg_temp.try(format('select public.portal_exam_grade(%L, %L, null)', a.id, jsonb_build_object((select id from public.portal_exam_questions where exam_id = a.exam_id and not a.question_order ? id::text limit 1), 1))) like '%not in this exam%' from public.portal_exam_attempts a where a.candidate_id = pg_temp.id('d1');
insert into r select 'on paper only one total is taken, out of 10', x->'rows'->0->>'message' like 'Enter one total mark%' and x->>'total' = '10.00' from (select public.portal_exam_offline_marks(pg_temp.id('e1'), '[{"student_id":"V2018-9","scores":{"a":1}}]', 'paper') x) q;
delete from public.portal_question_bank where course_code = 'V2018A';
insert into r select 'removing a bank question leaves the exam as it is', (select bank_id is null and prompt = 'Easy 1' from public.portal_exam_questions where id = pg_temp.id('f1'));
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.18 checks failed'; end if; end $$;
rollback;
