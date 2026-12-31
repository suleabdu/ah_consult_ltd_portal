-- V20.44: only an ongoing course can be deferred; a course with a published result is completed. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop; grant all on r to authenticated;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-000020440' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.ask(scope text, codes text) returns text language sql as $$ select pg_temp.try(format('select public.request_deferment(%L, %L, %L::text[], ''work'', ''A new work schedule until April'', null)', pg_temp.id('c', 1), scope, codes)) $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2044.test' from generate_series(1, 2) n;
delete from public.staff where id = pg_temp.id('a', 2);
insert into public.staff(id, email, full_name, role, status) values (pg_temp.id('a', 2), 'u2@v2044.test', 'Admin', 'administrator', 'approved');
insert into public.courses(code, name, category, fee_ngn) select 'V2044' || c, 'Course ' || c, 'V2044', 1000 from unnest(array['A','B','C']) c;
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b', 1), 'V2044', 2039, 1, now() - interval '3 days', now() - interval '1 day', false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) values (pg_temp.id('c', 1), pg_temp.id('a', 1), pg_temp.id('b', 1), 'submitted', 'V2044-001', 'approved', '{"surname":"Student","firstName":"One"}');
insert into public.application_courses(application_id, course_code, fee_ngn) select pg_temp.id('c', 1), 'V2044' || c, 1000 from unnest(array['A','B','C']) c;
-- A is completed; B has marks that are not published yet; C has none.
insert into public.exam_results(application_id, course_code, attendance, ca, exams, scheme_id, approved_at, published_at) select pg_temp.id('c', 1), x.c, 30, 20, 20, (select max(id) from public.grading_schemes), x.p, x.p from (values ('V2044A', now()), ('V2044B', null)) x(c, p);
select pg_temp.be(1);
insert into r select 'a completed course cannot be deferred', pg_temp.ask('courses', '{V2044A}') like 'You have completed Course A (V2044) and have the result%';
insert into r select 'nor together with an ongoing one', pg_temp.ask('courses', '{V2044A,V2044C}') like 'You have completed Course A (V2044)%' and not exists (select 1 from public.deferments where application_id = pg_temp.id('c', 1));
insert into r select 'the choices are the ongoing courses', (select array_agg(c->>'code' order by c->>'code') from jsonb_array_elements(public.student_deferment_options(pg_temp.id('c', 1))->'courses') c) = array['V2044B','V2044C'];
insert into r select 'an ongoing course can be deferred', pg_temp.ask('courses', '{V2044C}') = 'ok';
update public.deferments set status = 'cancelled' where application_id = pg_temp.id('c', 1);
insert into r select 'the whole intake can be asked for', pg_temp.ask('intake', '{}') = 'ok';
insert into r select 'and means the ongoing courses', (select array(select unnest(course_codes) order by 1) from public.deferments where application_id = pg_temp.id('c', 1) and status = 'pending') = array['V2044B','V2044C'];
-- The result of B is published while the request waits.
update public.exam_results set approved_at = now(), published_at = now() where application_id = pg_temp.id('c', 1) and course_code = 'V2044B';
select pg_temp.be(2);
insert into r select 'staff cannot approve it once the result is out', pg_temp.try(format('select public.admin_review_deferment(%L, ''approved'', null)', d.id)) like 'The student has completed Course B (V2044)%' from public.deferments d where application_id = pg_temp.id('c', 1) and status = 'pending';
insert into r select 'nothing was postponed', not exists (select 1 from public.application_courses where application_id = pg_temp.id('c', 1) and deferred);
insert into r select 'staff can still reject it', pg_temp.try(format('select public.admin_review_deferment(%L, ''rejected'', ''Completed'')', d.id)) = 'ok' from public.deferments d where application_id = pg_temp.id('c', 1) and status = 'pending';
select pg_temp.be(1);
insert into r select 'the student asks again for the ongoing course', pg_temp.ask('courses', '{V2044C}') = 'ok';
select pg_temp.be(2);
insert into r select 'and staff approve it', pg_temp.try(format('select public.admin_review_deferment(%L, ''approved'', null)', d.id)) = 'ok' from public.deferments d where application_id = pg_temp.id('c', 1) and status = 'pending';
insert into r select 'only that course is postponed', (select array_agg(course_code) from public.application_courses where application_id = pg_temp.id('c', 1) and deferred) = array['V2044C'];
insert into r select 'visitors and students cannot call the check itself', not has_function_privilege('anon', 'public.completed_courses_among(uuid,text[])', 'execute') and not has_function_privilege('authenticated', 'public.completed_courses_among(uuid,text[])', 'execute');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
rollback;
