-- V20.19: marks taken off for a wrong choice (108). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\ir as_student.sql
create temp table r(name text, ok boolean);
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000019' || p)::uuid $$;
insert into auth.users(id, email) values (pg_temp.id('a1'), 'u1@v2019.test');
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','u1@v2019.test','administrator','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2019A','Revit','V2019',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2019',2037,1,now() - interval '3 days',now() - interval '1 day',false);
select set_config('request.jwt.claim.sub', pg_temp.id('a1')::text, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id('a1'), 'role', 'authenticated')::text, true);
insert into public.portal_exams(id, title, course_code, intake_id, duration_minutes) values (pg_temp.id('e1'),'Wrong','V2019A',pg_temp.id('b1'),60);
insert into public.portal_exam_questions(id, exam_id, kind, prompt, options, correct, marks, position) values
  (pg_temp.id('f1'),pg_temp.id('e1'),'single','a','["x","y"]','[0]',2,1), (pg_temp.id('f2'),pg_temp.id('e1'),'multiple','b','["x","y","z"]','[0,1]',3,2), (pg_temp.id('f3'),pg_temp.id('e1'),'true_false','c','[]','[0]',2,3), (pg_temp.id('f4'),pg_temp.id('e1'),'short','d','[]','["yes"]',2,4), (pg_temp.id('f5'),pg_temp.id('e1'),'essay','e','[]',null,5,5);
select pg_temp.enrol(pg_temp.id('e1'), 'c' || n || '@v2019.test', 'V2019-' || n) from generate_series(1, 3) n;
insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) select pg_temp.id('d' || n), pg_temp.id('e1'), 'Cand ' || n, 'c' || n || '@v2019.test', 'V2019-' || n from generate_series(1, 3) n;
create function pg_temp.score(a1 jsonb, a2 jsonb, a3 jsonb, a4 jsonb) returns jsonb language sql as $$ select public.portal_exam_autoscore(pg_temp.id('e1'), jsonb_strip_nulls(jsonb_build_object(pg_temp.id('f1'), a1, pg_temp.id('f2'), a2, pg_temp.id('f3'), a3, pg_temp.id('f4'), a4))) $$;
insert into r select 'off to begin with: a wrong answer scores 0', (select wrong_mark = 0 from public.portal_exams where id = pg_temp.id('e1')) and (s->'auto_scores'->>pg_temp.id('f1')::text)::numeric = 0 and (s->>'auto_score')::numeric = 5 from (select pg_temp.score('1', '[0,1]', '0', '"no"') s) q;
insert into r select 'only the listed shares are accepted', pg_temp.try('update public.portal_exams set wrong_mark = 0.9 where id = pg_temp.id(''e1'')') like '23514%';
update public.portal_exams set wrong_mark = 0.25 where id = pg_temp.id('e1');
insert into r select 'a wrong choice loses a quarter; right answers keep full marks', (s->'auto_scores'->>pg_temp.id('f1')::text)::numeric = -0.5 and (s->>'auto_score')::numeric = 4.5 from (select pg_temp.score('1', '[0,1]', '0', null) s) q;
insert into r select 'part of a several-answers question is a wrong choice', (s->'auto_scores'->>pg_temp.id('f2')::text)::numeric = -0.75 from (select pg_temp.score(null, '[0]', null, null) s) q;
insert into r select 'no answer, and an emptied choice, lose nothing', (s->'auto_scores'->>pg_temp.id('f1')::text)::numeric = 0 and (s->'auto_scores'->>pg_temp.id('f2')::text)::numeric = 0 from (select pg_temp.score(null, '[]', null, null) s) q;
insert into r select 'typed answers lose nothing', (s->'auto_scores'->>pg_temp.id('f4')::text)::numeric = 0 from (select pg_temp.score('0', null, null, '"no"') s) q;
insert into r select 'the automatic score does not go below 0', (s->>'auto_score')::numeric = 0 from (select pg_temp.score('1', '[2]', '1', null) s) q;
select public.portal_exam_set_status(pg_temp.id('e1'),'published');
insert into r select 'the candidate is told before starting and on the paper', (public.portal_exam_candidate_exams('c1@v2019.test','V2019-1')->'exams'->0->>'wrong_mark')::numeric = 0.25 and (public.portal_exam_start('c1@v2019.test','V2019-1',pg_temp.id('e1'),lpad('1',64,'0'),null,null)->'exam'->>'wrong_mark')::numeric = 0.25;
select public.portal_exam_start('c2@v2019.test','V2019-2',pg_temp.id('e1'),lpad('2',64,'0'),null,null);
insert into r select 'the rule is fixed once someone has started', pg_temp.try('update public.portal_exams set wrong_mark = 0 where id = pg_temp.id(''e1'')') like '%cannot change after candidates have started%';
select public.portal_exam_submit(lpad('1',64,'0'), jsonb_build_object(pg_temp.id('f1'), 1, pg_temp.id('f2'), '[2]'::jsonb, pg_temp.id('f3'), 1), false);
insert into r select 'a whole exam does not go below 0', final_score = 0 and max_score = 14 and not needs_marking from public.portal_exam_attempts where candidate_id = pg_temp.id('d1');
select public.portal_exam_submit(lpad('2',64,'0'), jsonb_build_object(pg_temp.id('f1'), 1, pg_temp.id('f2'), '[0,1]'::jsonb, pg_temp.id('f5'), 'text'), false);
select public.portal_exam_grade((select id from public.portal_exam_attempts where candidate_id = pg_temp.id('d2')), jsonb_build_object(pg_temp.id('f5'), 4), null);
insert into r select 'marked by hand and automatic marks add up', final_score = 6.5 from public.portal_exam_attempts where candidate_id = pg_temp.id('d2');
select public.portal_exam_grade((select id from public.portal_exam_attempts where candidate_id = pg_temp.id('d2')), jsonb_build_object(pg_temp.id('f5'), 4, pg_temp.id('f1'), 0), null);
insert into r select 'the marker can give 0 instead of the loss', final_score = 7 from public.portal_exam_attempts where candidate_id = pg_temp.id('d2');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.19 checks failed'; end if; end $$;
rollback;
