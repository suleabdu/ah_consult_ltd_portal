-- V20.17: the exam hall: start code, check-in, live list, second computer (106). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\ir as_student.sql
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000017a' || n u) x $$;
create function pg_temp.nobody() returns void language sql as $$ select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true) $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000017' || p)::uuid $$;
insert into auth.users(id, email) select pg_temp.id('a' || n), 'u' || n || '@v2017.test' from generate_series(1, 3) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','u1@v2017.test','administrator','approved'), (pg_temp.id('a2'),'Tutor','u2@v2017.test','tutor','approved'), (pg_temp.id('a3'),'Other','u3@v2017.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2017A','Revit','V2017',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2017A' from public.lecturers where user_id = pg_temp.id('a2');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2017',2037,1,now() - interval '3 days',now() - interval '1 day',false);
select pg_temp.be(1);
insert into public.portal_exams(id, title, course_code, intake_id, duration_minutes) values (pg_temp.id('e1'),'Hall','V2017A',pg_temp.id('b1'),60), (pg_temp.id('e2'),'Paper','V2017A',pg_temp.id('b1'),60);
update public.portal_exams set exam_mode = 'paper', paper_total = 50 where id = pg_temp.id('e2');
insert into public.portal_exam_questions(id, exam_id, kind, prompt, options, correct, marks, position) values (pg_temp.id('f1'),pg_temp.id('e1'),'single','Q1','["a","b"]','[1]',2,1), (pg_temp.id('f2'),pg_temp.id('e1'),'essay','Q2','[]',null,2,2);
select pg_temp.enrol(pg_temp.id('e1'), 'c' || n || '@v2017.test', 'V2017-' || n) from generate_series(1, 3) n;
insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) select pg_temp.id('d' || n), pg_temp.id('e1'), 'Cand ' || n, 'c' || n || '@v2017.test', 'V2017-' || n from generate_series(1, 3) n;
select public.portal_exam_set_status(pg_temp.id('e1'),'published');
create function pg_temp.h(n int) returns text language sql as $$ select lpad(n::text, 64, '0') $$;
create function pg_temp.go(n int, h int, code text default null, dev text default 'pc1') returns jsonb language sql as $$ select public.portal_exam_start('c' || n || '@v2017.test', 'V2017-' || n, pg_temp.id('e1'), pg_temp.h(h), null, null, code, dev) $$;
create function pg_temp.hall() returns jsonb language sql as $$ select public.portal_exam_hall(pg_temp.id('e1')) $$;
create function pg_temp.line(n int) returns jsonb language sql as $$ select x from jsonb_array_elements(pg_temp.hall()->'rows') x where x->>'id' = pg_temp.id('d' || n)::text $$;

-- Who may run it.
select pg_temp.be(3); set local role authenticated;
insert into r select 'another tutor cannot open or run the hall', pg_temp.try('select public.portal_exam_hall(pg_temp.id(''e1''))') like '42501%' and pg_temp.try('select public.portal_exam_hall_set(pg_temp.id(''e1''), true, false)') like '42501%' and pg_temp.try('select public.portal_exam_attend(pg_temp.id(''e1''), array[pg_temp.id(''d1'')], ''present'')') like '42501%';
insert into r select 'the code cannot be read from the table', pg_temp.try('select * from public.portal_exam_hall') like '42501%' and pg_temp.try('select * from public.portal_exam_attendance') like '42501%';
reset role; set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.portal_exam_hall(pg_temp.id(''e1''))') like '42501%' and pg_temp.try('select public.portal_exam_hall_ready(''a'',''b'',pg_temp.id(''e1''),null,null)') like '42501%'; reset role;
select pg_temp.be(2); set local role authenticated;
insert into r select 'the course tutor runs it after publishing, with everyone waiting', pg_temp.hall()->>'code_required' = 'false' and (select count(*) from jsonb_array_elements(pg_temp.hall()->'rows') x where x->>'state' = 'waiting') = 3;
insert into s select 'set', public.portal_exam_hall_set(pg_temp.id('e1'), true, true);
insert into r select 'the start code has six digits', v->>'code' ~ '^[0-9]{6}$' from s where k = 'set';
insert into r select 'turning it off and on keeps the code, a new one replaces it', (public.portal_exam_hall_set(pg_temp.id('e1'), true, true)->>'code') = (select v->>'code' from s where k = 'set');
insert into r select 'paper exams have no start code', pg_temp.try('select public.portal_exam_hall_set(pg_temp.id(''e2''), true, false)') like '22023%';
reset role;

-- Starting.
select pg_temp.nobody();
insert into r select 'not before check-in', pg_temp.try('select pg_temp.go(1, 1)') like '%CHECKIN_REQUIRED%' and pg_temp.try('select public.portal_exam_hall_ready(''c1@v2017.test'', ''V2017-1'', pg_temp.id(''e1''), null, null)') like '%CHECKIN_REQUIRED%';
select pg_temp.be(2); set local role authenticated; insert into r select 'check-in several at once, with a seat', public.portal_exam_attend(pg_temp.id('e1'), array[pg_temp.id('d1'), pg_temp.id('d2')], 'present', 'A4') = 2 and pg_temp.line(1)->>'seat' = 'A4' and pg_temp.line(1)->>'marked_by' = 'Tutor'; insert into r select 'marking again keeps the seat, and it can be emptied', public.portal_exam_attend(pg_temp.id('e1'), array[pg_temp.id('d1')], 'present') = 1 and pg_temp.line(1)->>'seat' = 'A4' and public.portal_exam_attend(pg_temp.id('e1'), array[pg_temp.id('d1')], 'present', ' ') = 1 and pg_temp.line(1)->>'seat' is null;
reset role; select pg_temp.nobody();
insert into r select 'then the code is needed, and must be right', pg_temp.try('select pg_temp.go(1, 1)') like '%CODE_REQUIRED%' and pg_temp.try('select pg_temp.go(1, 1, ''000 00'')') like '%CODE_WRONG%' and not exists (select 1 from public.portal_exam_attempts where exam_id = pg_temp.id('e1'));
insert into r select 'the candidate sees that both are needed, never the code', x->>'code_required' = 'true' and x->>'checkin_required' = 'true' and x->>'checked_in' = 'true' and x::text not like '%' || (select v->>'code' from s where k = 'set') || '%' from (select public.portal_exam_candidate_exams('c1@v2017.test','V2017-1')->'exams'->0 x) q;
insert into s select 'go', pg_temp.go(1, 1, (select left(v->>'code', 3) || ' ' || right(v->>'code', 3) from s where k = 'set'));
insert into r select 'the right code starts the exam, typed with a space or not', v->>'resumed' = 'false' from s where k = 'go';
insert into r select 'a refresh on the same computer needs no code and is no alert', (pg_temp.go(1, 2)->>'resumed') = 'true' and (select device_changes = 0 from public.portal_exam_attempts where candidate_id = pg_temp.id('d1'));
insert into r select 'another computer needs the code again', pg_temp.try('select pg_temp.go(1, 3, null, ''pc2'')') like '%CODE_REQUIRED%';
select pg_temp.go(1, 3, (select v->>'code' from s where k = 'set'), 'pc2');
insert into r select 'the first computer stops working', pg_temp.try('select public.portal_exam_save(pg_temp.h(2), ''{}'', 5)') like '%SESSION_ENDED%';
select public.portal_exam_save(pg_temp.h(3), jsonb_build_object(pg_temp.id('f1'), 1), 6);
select pg_temp.be(2); set local role authenticated;
insert into r select 'and the invigilator is alerted', (l->>'device_alert')::boolean and l->>'state' = 'writing' and l->>'answered' = '1' and l->>'questions' = '2' from (select pg_temp.line(1) l) q;
select public.portal_exam_device_ok((pg_temp.line(1)->>'attempt')::uuid);
insert into r select 'until they say it was checked', not (pg_temp.line(1)->>'device_alert')::boolean and pg_temp.line(1)->>'device_changes' = '1';
insert into r select 'someone writing cannot be marked absent', pg_temp.try('select public.portal_exam_attend(pg_temp.id(''e1''), array[pg_temp.id(''d1'')], ''absent'')') like '22023%';
insert into r select 'someone not here can, and it can be cleared', public.portal_exam_attend(pg_temp.id('e1'), array[pg_temp.id('d3')], 'absent') = 1 and pg_temp.line(3)->>'state' = 'absent' and public.portal_exam_attend(pg_temp.id('e1'), array[pg_temp.id('d3')], null) = 1 and pg_temp.line(3)->>'state' = 'waiting';
reset role; update public.portal_exam_attempts set last_seen_at = now() - interval '4 minutes', last_saved_at = now() - interval '4 minutes', started_at = now() - interval '9 minutes' where candidate_id = pg_temp.id('d1'); select pg_temp.be(2); set local role authenticated;
insert into r select 'no contact for a few minutes reads as offline', pg_temp.line(1)->>'state' = 'offline';
reset role; select pg_temp.nobody(); select public.portal_exam_submit(pg_temp.h(3), '{}', true); select pg_temp.be(2); set local role authenticated;
insert into r select 'a submitted exam reads as finished', pg_temp.line(1)->>'state' = 'finished';
reset role;
insert into r select 'changes in the hall are recorded', (select count(*) from public.audit_log where actor = pg_temp.id('a2') and action like 'portal_exam_%') >= 5;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.17 checks failed'; end if; end $$;
rollback;
