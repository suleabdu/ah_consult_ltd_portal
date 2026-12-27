-- V20.16: the CBT exam screen: mixed options, pictures, marked for review, late answers (105). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\ir as_student.sql
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000016a' || n u) x $$;
create function pg_temp.nobody() returns void language sql as $$ select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000016' || p)::uuid $$;
insert into auth.users(id, email) select pg_temp.id('a' || n), 'u' || n || '@v2016.test' from generate_series(1, 3) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','u1@v2016.test','administrator','approved'), (pg_temp.id('a2'),'Tutor','u2@v2016.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2016A','Revit','V2016',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2016A' from public.lecturers where user_id = pg_temp.id('a2');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2016',2036,1,now() - interval '3 days',now() - interval '1 day',false);
select pg_temp.be(1);
insert into public.portal_exams(id, title, course_code, intake_id, duration_minutes, shuffle_questions) values (pg_temp.id('e1'),'CBT one','V2016A',pg_temp.id('b1'),60,false);
insert into r select 'a new exam shows one question at a time, mixes options and allows ten minutes for a dropped connection', (layout, shuffle_options, late_minutes) = ('single', true, 10) from public.portal_exams where id = pg_temp.id('e1');
insert into public.portal_exam_questions(id, exam_id, kind, prompt, options, correct, marks, position, keep_order, image_path, image_alt) values
 (pg_temp.id('f1'),pg_temp.id('e1'),'single','Q1','["a","b","c","d","e","f"]','[2]',2,1,false,'00000000-0000-0000-0000-0000000016e1/plan.png','A floor plan'),
 (pg_temp.id('f2'),pg_temp.id('e1'),'multiple','Q2','["a","b","c","All of the above"]','[3]',2,2,false,null,null),
 (pg_temp.id('f3'),pg_temp.id('e1'),'single','Q3','["1","2","3","4","5"]','[0]',2,3,true,null,null), (pg_temp.id('f4'),pg_temp.id('e1'),'true_false','Q4','[]','[0]',2,4,false,null,null), (pg_temp.id('f5'),pg_temp.id('e1'),'essay','Q5','[]',null,2,5,false,null,null);
insert into r select 'a picture must sit in an exam folder', pg_temp.try($q$update public.portal_exam_questions set image_path = '../x.png' where id = pg_temp.id('f2')$q$) like '23514%';
select pg_temp.enrol(pg_temp.id('e1'), 'c' || n || '@v2016.test', 'V2016-' || n) from generate_series(1, 6) n;
insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) select pg_temp.id('d' || n), pg_temp.id('e1'), 'Cand ' || n, 'c' || n || '@v2016.test', 'V2016-' || n from generate_series(1, 6) n;
-- Pictures: the course tutor may add them to a draft, nobody else, and only an administrator after publishing.
select pg_temp.be(2); insert into r select 'the course tutor may add pictures to a draft', public.portal_exam_image_access('00000000-0000-0000-0000-0000000016e1/a.png', true);
select pg_temp.be(3); insert into r select 'someone else may not even see them', not public.portal_exam_image_access('00000000-0000-0000-0000-0000000016e1/a.png', false) and not public.portal_exam_image_access('bad/a.png', false);
select pg_temp.be(1); select public.portal_exam_set_status(pg_temp.id('e1'),'published');
select pg_temp.be(2); insert into r select 'after publishing the tutor sees pictures but cannot change them', public.portal_exam_image_access('00000000-0000-0000-0000-0000000016e1/a.png', false) and not public.portal_exam_image_access('00000000-0000-0000-0000-0000000016e1/a.png', true);
insert into r select 'browsers cannot call the exam engine', not has_function_privilege('authenticated','public.portal_exam_save(text,jsonb,bigint,jsonb)','execute') and not has_function_privilege('anon','public.portal_exam_submit(text,jsonb,boolean,bigint)','execute')
  and not has_function_privilege('authenticated','public.portal_exam_late(text,jsonb,bigint)','execute') and not has_function_privilege('authenticated','public.portal_exam_apply_late(uuid,jsonb,bigint)','execute');

-- Sitting it.
select pg_temp.nobody();
create function pg_temp.h(n int) returns text language sql as $$ select lpad(n::text, 64, '0') $$;
create function pg_temp.go(n int, h int) returns jsonb language sql as $$ select public.portal_exam_start('c' || n || '@v2016.test', 'V2016-' || n, pg_temp.id('e1'), pg_temp.h(h), null, null) $$;
create function pg_temp.att(n int) returns public.portal_exam_attempts language sql as $$ select a from public.portal_exam_attempts a where candidate_id = pg_temp.id('d' || n) order by attempt_no desc limit 1 $$;
insert into s select 'p' || n, pg_temp.go(n, n) from generate_series(1, 6) n;
insert into r select 'the options are mixed, the same ones for everybody', (select jsonb_agg(x order by x) from jsonb_array_elements(v->'questions'->0->'option_order') x) = '[0,1,2,3,4,5]' from s where k = 'p1';
insert into r select 'and differ between candidates', (select count(distinct v->'questions'->0->>'option_order') from s) > 1;
insert into r select '"All of the above", a fixed order, true or false and essays are not mixed', bool_and(v->'questions'->i->>'option_order' is null) from s, generate_series(1, 4) i;
insert into r select 'the answer key never leaves the server', not exists (select 1 from s where v::text like '%"correct"%');
insert into r select 'the picture and its description come with the question', v->'questions'->0->>'image_path' like '%/plan.png' and v->'questions'->0->>'image_alt' = 'A floor plan' and v->'exam'->>'layout' = 'single' from s where k = 'p1';
insert into s select 'save', public.portal_exam_save(pg_temp.h(1), jsonb_build_object(pg_temp.id('f1'), 2, pg_temp.id('f3'), 1), 100, jsonb_build_object('review', jsonb_build_array(pg_temp.id('f3'), 'not-a-question'), 'seen', jsonb_build_array(pg_temp.id('f1')), 'at', pg_temp.id('f3')));
insert into r select 'marked for review is kept, and only for real questions', (pg_temp.att(1)).exam_state->'review' = jsonb_build_array(pg_temp.id('f3')) and (pg_temp.att(1)).last_seen_at is not null;
insert into s select 'again', pg_temp.go(1, 11);
insert into r select 'signing in again keeps the order, the answers and the marks for review', (select v->'questions' from s where k = 'again') = (select v->'questions' from s where k = 'p1') and (select v->'state'->'review' from s where k = 'again') = jsonb_build_array(pg_temp.id('f3')) and (select v->'answers'->>(pg_temp.id('f1')::text) from s where k = 'again') = '2';
insert into s select 'sub', public.portal_exam_submit(pg_temp.h(11), jsonb_build_object(pg_temp.id('f1'), 2, pg_temp.id('f2'), '[3]'::jsonb, pg_temp.id('f3'), 1), false);
insert into r select 'marking uses the original option numbers', (pg_temp.att(1)).final_score = 4 and (select v->>'score' is null from s where k = 'sub');

-- The connection dropped before the end.
update public.portal_exam_attempts set answers = jsonb_build_object(pg_temp.id('f1'), 0), answers_seq = 100, deadline_at = now() - case candidate_id when pg_temp.id('d4') then interval '30 minutes' else interval '4 minutes' end where candidate_id in (select pg_temp.id('d' || n) from generate_series(2, 6) n);
insert into r select 'a normal save is refused after time', pg_temp.try($q$select public.portal_exam_save(pg_temp.h(2), '{}', 101)$q$) like '%TIME_UP%';
insert into s select 'late2', public.portal_exam_submit(pg_temp.h(2), jsonb_build_object(pg_temp.id('f1'), 2), true, 200);
insert into r select 'answers sent late count, and the marker is told', (pg_temp.att(2)).final_score = 2 and (pg_temp.att(2)).late_sync->>'changed' = '1' and ((pg_temp.att(2)).late_sync->>'seconds')::int between 230 and 300 and (pg_temp.att(2)).late_sync->'before' = jsonb_build_object(pg_temp.id('f1'), 0) and (pg_temp.att(2)).auto_submitted from s where k = 'late2' and (v->>'late_kept')::boolean;
select public.portal_exam_close_expired(pg_temp.id('e1'));
insert into r select 'the clock closed the others', (select count(*) from public.portal_exam_attempts where exam_id = pg_temp.id('e1') and status = 'in_progress') = 0;
insert into s select 'late3', public.portal_exam_late(pg_temp.h(3), jsonb_build_object(pg_temp.id('f1'), 2), 200);
insert into r select 'late answers still count after the clock closed the exam', (pg_temp.att(3)).final_score = 2 and (v->>'late_kept')::boolean from s where k = 'late3';
insert into r select 'but only once', not (public.portal_exam_late(pg_temp.h(3), jsonb_build_object(pg_temp.id('f1'), 1), 300)->>'late_kept')::boolean and (pg_temp.att(3)).answers->>(pg_temp.id('f1')::text) = '2';
insert into r select 'not after the time allowed for it', not (public.portal_exam_late(pg_temp.h(4), jsonb_build_object(pg_temp.id('f1'), 2), 200)->>'late_kept')::boolean and (pg_temp.att(4)).late_sync is null;
insert into r select 'not when they are older than what is saved', not (public.portal_exam_late(pg_temp.h(5), jsonb_build_object(pg_temp.id('f1'), 2), 99)->>'late_kept')::boolean;
select pg_temp.be(1); select public.portal_exam_grade((pg_temp.att(6)).id, '{}', null); select pg_temp.nobody();
insert into r select 'not after the attempt was marked', not (public.portal_exam_late(pg_temp.h(6), jsonb_build_object(pg_temp.id('f1'), 2), 200)->>'late_kept')::boolean;
insert into r select 'and never for a stranger', pg_temp.try($q$select public.portal_exam_late(pg_temp.h(77), '{}', 1)$q$) like '%SESSION_ENDED%';
select pg_temp.be(1);
insert into r select 'mixing options is locked once candidates have started', pg_temp.try($q$update public.portal_exams set shuffle_options = false where id = pg_temp.id('e1')$q$) like '%cannot change after candidates%';
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.16 checks failed'; end if; end $$;
rollback;
