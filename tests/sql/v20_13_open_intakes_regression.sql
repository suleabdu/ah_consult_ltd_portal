-- V20.13: applying for another open intake, and adding a course while the programme runs (103). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(k text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000013' || k)::uuid $$;
create function pg_temp.be(k text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id(k)::text u) x $$;

insert into auth.users(id, email) select pg_temp.id('a' || n), 'u' || n || '@v2013.test' from generate_series(1, 4) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin Thirteen','u1@v2013.test','administrator','approved');
insert into public.courses(code, name, category, fee_ngn, is_active, workflow_status) values ('V2013A','Revit','V2013',1000,true,'published'), ('V2013B','CAD','V2013',2500,true,'published');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values
 (pg_temp.id('b1'),'V2013 current',2036,1,now() - interval '60 days',now() - interval '20 days',true),
 (pg_temp.id('b2'),'V2013 next',2036,2,now() - interval '1 day',now() + interval '30 days',true),
 (pg_temp.id('b3'),'V2013 old',2034,1,now() - interval '2 years',now() - interval '1 year',true),
 (pg_temp.id('b4'),'V2013 shut',2036,3,now() - interval '9 days',now() - interval '2 days',true);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, reviewed_at, form_data) values
 (pg_temp.id('c2'),pg_temp.id('a2'),pg_temp.id('b1'),'approved','V2013-002','approved',now() - interval '15 days','{"surname":"Eze","firstName":"Ngozi"}'),
 (pg_temp.id('c3'),pg_temp.id('a3'),pg_temp.id('b3'),'approved','V2013-003','approved',now() - interval '1 year','{"surname":"Obi","firstName":"Uche"}');
insert into public.application_courses(application_id, course_code, fee_ngn) values (pg_temp.id('c2'),'V2013A',1000), (pg_temp.id('c3'),'V2013A',1000);
update public.payment_providers set is_default = false, enabled = false;
insert into public.payment_providers(kind, label, enabled, is_default, config) values ('manual','V2013 bank',true,true,'{"bank_name":"Test Bank","account_name":"AH Test","account_number":"0123456789","note":"private"}');

-- A student in the middle of a programme applies for the next intake.
select pg_temp.be('a2'); set local role authenticated;
insert into r select 'a current student may apply before the programme ends', (public.student_next_intake_eligibility()->>'eligible')::boolean and (public.student_next_intake_eligibility(pg_temp.id('b2'))->>'eligible')::boolean;
insert into r select 'a closed intake is still refused', pg_temp.try($q$select public.start_application(pg_temp.id('b4'))$q$) like '%not open%';
insert into s select 'draft', to_jsonb(public.start_application(pg_temp.id('b2')));
insert into r select 'the new application starts as a draft beside the current one', (select v->>'status' from s where k = 'draft') = 'draft' and (select count(*) from public.applications where user_id = pg_temp.id('a2')) = 2;
insert into r select 'asking again opens the same draft', (public.start_application(pg_temp.id('b2'))).id::text = (select v->>'id' from s where k = 'draft');
insert into r select 'only one application at a time, and the message names it', (select not (j->>'eligible')::boolean and j->>'reason' like '%V2013 next%' and j->>'in_progress' = (select v->>'id' from s where k = 'draft') from (select public.student_next_intake_eligibility() j) x);

-- The same student adds a course although applications for their own intake have closed, until the next intake starts (135).
insert into r select 'no course is added once the next intake has started', not (e->>'eligible')::boolean and e->>'new_intake' = 'V2013 shut' and e->>'reason' like '%V2013 shut intake has started%' and public.student_course_addition_options(pg_temp.id('c2')) = '[]' and pg_temp.try($q$select public.request_course_addition(pg_temp.id('c2'), 'V2013B')$q$) like '%apply for a new intake%' from (select public.student_course_addition_eligibility(pg_temp.id('c2')) e) x;
reset role; update public.intakes set opens_at = now() + interval '1 day' where id in (pg_temp.id('b2'), pg_temp.id('b4')); set local role authenticated;
insert into r select 'a course can be added while the programme runs', (public.student_course_addition_eligibility(pg_temp.id('c2'))->>'eligible')::boolean and public.student_course_addition_options(pg_temp.id('c2')) @> '[{"code":"V2013B"}]' and not public.student_course_addition_options(pg_temp.id('c2')) @> '[{"code":"V2013A"}]';
insert into r select 'the bank details are given without other settings', public.student_payment_account() = '{"bank":"Test Bank","account_name":"AH Test","account_number":"0123456789"}';
insert into s select 'add', to_jsonb(public.request_course_addition(pg_temp.id('c2'), 'V2013B'));
insert into r select 'the request waits for payment', (select v->>'status' = 'pending_payment' and (v->>'fee_ngn')::int = 2500 from s where k = 'add');
select public.claim_addition((select (v->>'id')::uuid from s where k = 'add'));
insert into r select 'the student cannot approve it', pg_temp.try($q$select public.admin_confirm_addition_payment((select (v->>'id')::uuid from s where k = 'add'), 'confirmed')$q$) like '%cannot confirm%' and pg_temp.try($q$select public.admin_review_addition((select (v->>'id')::uuid from s where k = 'add'), 'approved')$q$) like '%approval is required%';
reset role;
insert into r select 'nothing is enrolled before approval', not exists (select 1 from public.application_courses where application_id = pg_temp.id('c2') and course_code = 'V2013B');
select pg_temp.be('a1'); set local role authenticated;
insert into r select 'approval needs the payment first', pg_temp.try($q$select public.admin_review_addition((select (v->>'id')::uuid from s where k = 'add'), 'approved')$q$) like '%not ready%';
select public.admin_confirm_addition_payment((select (v->>'id')::uuid from s where k = 'add'), 'confirmed');
select public.admin_review_addition((select (v->>'id')::uuid from s where k = 'add'), 'approved');
reset role;
insert into r select 'once approved, the course is on the student''s record', exists (select 1 from public.application_courses where application_id = pg_temp.id('c2') and course_code = 'V2013B');
update public.intakes set opens_at = now() - interval '1 day' where id in (pg_temp.id('b2'), pg_temp.id('b4'));
select pg_temp.be('a2'); set local role authenticated; select public.student_portal_enter();
insert into s select 'portal', public.portal_data();
insert into r select 'and shows in the portal, with the open intake and its closing date', (select exists (select 1 from jsonb_array_elements(v->'applications') a, jsonb_array_elements(a->'courses') c where c->>'code' = 'V2013B') and exists (select 1 from jsonb_array_elements(v->'open_intakes') i where i->>'label' = 'V2013 next' and i->>'closes_at' is not null) and not exists (select 1 from jsonb_array_elements(v->'open_intakes') i where i->>'label' = 'V2013 shut') from s where k = 'portal');
reset role;

-- Someone whose programme ended long ago applies again instead.
select pg_temp.be('a3'); set local role authenticated;
insert into r select 'a finished programme takes no more courses, but a new application', not (public.student_course_addition_eligibility(pg_temp.id('c3'))->>'eligible')::boolean and public.student_course_addition_options(pg_temp.id('c3')) = '[]' and pg_temp.try($q$select public.request_course_addition(pg_temp.id('c3'), 'V2013B')$q$) like '%programme has ended%' and (public.student_next_intake_eligibility()->>'eligible')::boolean;
insert into r select 'another student''s record cannot be used', pg_temp.try($q$select public.request_course_addition(pg_temp.id('c2'), 'V2013B')$q$) like '%not found%';
reset role;
select pg_temp.be('a4'); set local role authenticated; insert into r select 'the bank details are for admitted students', public.student_payment_account() is null; reset role;
set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.student_payment_account()') like '42501%' and pg_temp.try('select public.student_next_intake_eligibility()') like '42501%' and pg_temp.try($q$select public.course_addition_block(pg_temp.id('c2'))$q$) like '42501%'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.13 checks failed'; end if; end $$;
rollback;
