-- V20.38: every page and document gives the same average, grade and count for one student. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean, got text) on commit drop; grant all on r to authenticated;
create temp table s(k text primary key, v jsonb) on commit drop; grant all on s to authenticated;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-000020380' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2038.test' from generate_series(1, 5) n;
insert into public.courses(code, name, category, fee_ngn) select 'V2038' || c, 'Course ' || c, 'V2038', 1000 from unnest(array['A','B','C','D']) c;
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1), 'V2038', 2037, 1, now() - interval '3 days', now() - interval '1 day', false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) select pg_temp.id('c', n), pg_temp.id('a', n), pg_temp.id('b', 1), 'submitted', 'V2038-00' || n, 'approved', jsonb_build_object('surname', 'Student', 'firstName', 'S' || n) from generate_series(1, 5) n;
-- 1: three courses, one postponed after its mark was published. 2: one course. 3: two courses, one mark missing. 4 and 5: nothing yet.
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values
  (pg_temp.id('c',1),'V2038A',1000,false), (pg_temp.id('c',1),'V2038B',1000,false), (pg_temp.id('c',1),'V2038C',1000,false), (pg_temp.id('c',1),'V2038D',1000,false),
  (pg_temp.id('c',2),'V2038A',1000,false), (pg_temp.id('c',3),'V2038A',1000,false), (pg_temp.id('c',3),'V2038B',1000,false), (pg_temp.id('c',4),'V2038A',1000,false), (pg_temp.id('c',5),'V2038A',1000,false);
-- Newer rules with their own letters: results already marked keep theirs.
insert into public.grading_schemes overriding system value select (x).* from (select jsonb_populate_record(g, jsonb_build_object('id', (select max(id) + 1 from public.grading_schemes), 'bands', '[{"min":70,"name":"Distinction","pass":true,"letter":"A1"},{"min":60,"name":"Credit","pass":true,"letter":"B2"},{"min":50,"name":"Pass","pass":true,"letter":"C4"},{"min":0,"name":"Fail","pass":false,"letter":"F9"}]'::jsonb)) x from public.grading_schemes g order by id desc limit 1) y;
create temp table rules on commit drop as select max(id) as newest, max(id) - 1 as older from public.grading_schemes;
create function pg_temp.put(n int, c text, a int, t int, e int, newer boolean) returns void language sql as $$
  insert into public.exam_results(application_id, course_code, attendance, ca, exams, scheme_id, approved_at, published_at) select pg_temp.id('c', n), 'V2038' || c, a, t, e, case when newer then newest else older end, now(), now() from rules $$;
select pg_temp.put(1,'A',32,20,21,false), pg_temp.put(1,'B',30,20,17,true), pg_temp.put(1,'C',30,20,20,true), pg_temp.put(1,'D',10,5,5,true), pg_temp.put(2,'A',40,30,20,false), pg_temp.put(3,'A',40,30,30,false);
select set_config('ahct.package_plan', 'on', true);
update public.application_courses set deferred = true where application_id = pg_temp.id('c',1) and course_code = 'V2038D';
select pg_temp.be(1); set local role authenticated; select public.student_portal_enter(); insert into s select 'one', jsonb_build_object('full', public.my_full_result(), 'portal', public.portal_data()->'performance', 'record', public.student_academic_record(null)->'summary'); reset role;
insert into s select 'check', public.verify_document_code((select v->'full'->>'reference' from s where k = 'one'));
insert into r select 'the marks are as planned: 73, 67, 70 and a postponed 20', (select array_agg(total order by course_code) from public.exam_results where application_id = pg_temp.id('c',1)) = array[73,67,70,20], (select array_agg(total order by course_code)::text from public.exam_results where application_id = pg_temp.id('c',1));
insert into r select 'the average is 70 on the slip, the home page, the record and the public check', (select v->'full'->>'average' from s where k='one')::numeric = 70 and (select v->'portal'->>'average' from s where k='one')::numeric = 70 and (select v->'record'->>'average' from s where k='one')::numeric = 70 and (select v->>'average' from s where k='check')::numeric = 70, (select string_agg(v::text, ' ') from s);
insert into r select 'three courses are counted everywhere', (select v->'full'->>'published' from s where k='one') = '3' and (select v->'full'->>'total' from s where k='one') = '3' and (select v->'portal'->>'graded' from s where k='one') = '3' and (select v->'record'->>'graded' from s where k='one') = '3' and (select jsonb_array_length(v->'courses') from s where k='check') = 3, null;
insert into r select 'the whole grade agrees', (select v->'full'->>'grade' from s where k='one') = 'Distinction' and (select v->>'overall' from s where k='check') = 'Distinction', null;
insert into r select 'each course keeps the letters of its own rules, on the slip and the public check', (select string_agg(public.grading_letter(c->'bands', c->>'grade'), ' ' order by c->>'code') from s, jsonb_array_elements(v->'full'->'courses') c where k='one') = 'A B2 A1' and (select string_agg(c->>'grade', ' ' order by c->>'code') from s, jsonb_array_elements(v->'courses') c where k='check') = 'A B2 A1', (select string_agg(public.grading_letter(c->'bands', c->>'grade'), ' ' order by c->>'code') from s, jsonb_array_elements(v->'full'->'courses') c where k='one');
insert into r select 'the position is among students with every result published', (select v->'portal'->>'rank' from s where k='one') = '2' and (select v->'portal'->>'class_size' from s where k='one') = '2', (select v->'portal'::text from s where k='one')::text;
select pg_temp.be(3); set local role authenticated; select public.student_portal_enter(); insert into s select 'three', jsonb_build_object('full', public.my_full_result(), 'portal', public.portal_data()->'performance', 'record', public.student_academic_record(null)->'summary'); reset role;
insert into r select 'with one mark missing the average so far agrees, and there is no position yet', (select v->'full'->>'average' from s where k='three')::numeric = 100 and (select v->'record'->>'average' from s where k='three')::numeric = 100 and (select v->'full'->>'published' || ' ' || (v->'full'->>'total') from s where k='three') = '1 2' and (select v->'record'->>'graded' || ' ' || (v->'record'->>'courses') from s where k='three') = '1 2' and (select jsonb_typeof(coalesce(v->'portal','null')) from s where k='three') = 'null', (select v::text from s where k='three');
select case when ok then 'PASS ' else 'FAIL ' end || name || case when ok then '' else ' -> ' || coalesce(left(got, 1500), '') end from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'v20.38 average checks failed'; end if; end $$;
rollback;
