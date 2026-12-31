-- V20.41: one form for a student's details, and calendar dates for every staff role (135). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000041' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.app(n int) returns public.applications language sql security definer as $$ select * from public.applications where id = pg_temp.id('c', n) $$;
create function pg_temp.req(n int) returns public.profile_changes language sql security definer as $$ select * from public.profile_changes where user_id = pg_temp.id('a', n) and status = 'pending' $$;
create function pg_temp.up(n int, d jsonb, pic text default null) returns text language sql as $$ select pg_temp.try(format('select public.student_update_profile(%L,%L,%L)', pg_temp.id('c', n), d, pic)) $$;
create function pg_temp.pic(n int, k int) returns text language sql immutable as $$ select pg_temp.id('a', n) || '/' || pg_temp.id('c', n) || '/change-17000000000' || lpad(k::text, 2, '0') || '.jpg' $$;

insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2041.test' from generate_series(1, 13) n;
insert into public.profiles(id, full_name, phone, email) select pg_temp.id('a', n), 'Hauwa Garba', '+2348030000001', 'u' || n || '@v2041.test' from generate_series(1, 13) n on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, email = excluded.email;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',2),'Registrar','u2@v2041.test','registrar','approved'), (pg_temp.id('a',3),'Finance','u3@v2041.test','finance','approved') on conflict (id) do update set role = excluded.role, status = excluded.status;
insert into public.intakes(id, label, year, month, opens_at) values (pg_temp.id('b',1), 'V2041', 2097, 7, now());
insert into public.applications(id, user_id, intake_id, status, admission_decision, student_id, passport_path, form_data) values
  (pg_temp.id('c',10), pg_temp.id('a',10), pg_temp.id('b',1), 'approved', 'approved', 'V2041-10', pg_temp.id('a',10) || '/old.jpg', '{"firstName":"Hauwa","surname":"Garba"}'),
  (pg_temp.id('c',11), pg_temp.id('a',11), pg_temp.id('b',1), 'approved', 'approved', 'V2041-11', null, '{}'),
  (pg_temp.id('c',12), pg_temp.id('a',12), pg_temp.id('b',1), 'submitted', 'pending', null, null, '{"firstName":"Hauwa","surname":"Garba"}');
insert into storage.objects(bucket_id, name) values ('passports', pg_temp.pic(10,1)), ('passports', pg_temp.pic(11,1));

set local role authenticated;
select pg_temp.be(10);
insert into s select 'first', public.student_update_profile(pg_temp.id('c',10), '{"dob":"2003-03-14","gender":"Female","address":" 12  Sample Road ","state":"Bauchi","phone":"0803 111 2222","education":"Secondary","email":"x@y.z","student_id":"X"}');
insert into r select 'missing details are saved at once, without a file or a reason', (select form_data->>'dob' = '2003-03-14' and form_data->>'gender' = 'Female' and form_data->>'address' = '12 Sample Road' and form_data->>'phone' = '+2348031112222' and form_data->>'education' = 'Secondary' and not form_data ?| array['email','student_id'] and student_id = 'V2041-10' from pg_temp.app(10)) and (select v->'waiting' = '[]' and jsonb_array_length(v->'saved') = 6 from s where k = 'first');
insert into r select 'nothing waits for the registrar', (pg_temp.req(10)).id is null;
insert into s select 'second', public.student_update_profile(pg_temp.id('c',10), '{"surname":"Garuba","dob":"2003-03-15","address":"14 New Road"}');
insert into r select 'a change to a name or birth date waits, the rest is saved', (select form_data->>'surname' = 'Garba' and form_data->>'dob' = '2003-03-14' and form_data->>'address' = '14 New Road' from pg_temp.app(10)) and (select changes = '{"surname":["Garba","Garuba"],"dob":["2003-03-14","2003-03-15"]}' and proof_path is null and reason is null from pg_temp.req(10)) and (select v->'saved' = '["address"]' and v->'waiting' @> '["dob","surname"]' from s where k = 'second');
insert into r select 'a later change joins the one that waits', pg_temp.up(10, '{"surname":"Garubba"}', pg_temp.pic(10,1)) = 'ok' and (select changes->'surname'->>1 = 'Garubba' and changes ? 'dob' and photo_path = pg_temp.pic(10,1) and old_photo_path like '%/old.jpg' from pg_temp.req(10));
insert into r select 'the photo on record stays until the decision', (select passport_path like '%/old.jpg' from pg_temp.app(10));
insert into r select 'wrong details are refused', pg_temp.up(10, '{"surname":"<b>x"}') like '22023%' and pg_temp.up(10, jsonb_build_object('dob', (current_date - 3650)::text)) like '22023%' and pg_temp.up(10, '{"gender":"Other"}') like '22023%' and pg_temp.up(10, '{"phone":"123"}') like '22023%' and pg_temp.up(10, '[]') like '22023%' and pg_temp.up(10, '{"firstName":""}') like '22023%';
insert into r select 'the photo of another student is refused', pg_temp.up(10, '{}', pg_temp.pic(11,1)) like '22023%';
insert into r select 'nobody changes the record of another student', pg_temp.up(11, '{"address":"Mine now"}') like '42501%';
select pg_temp.be(12); insert into r select 'an applicant uses the application form', pg_temp.up(12, '{"address":"New Road"}') like '42501%';
select pg_temp.be(11);
insert into r select 'an empty name that repeats the account name is filled in', pg_temp.up(11, '{"firstName":"Hauwa","surname":"Garba"}') = 'ok' and (select form_data->>'surname' = 'Garba' from pg_temp.app(11)) and (pg_temp.req(11)).id is null;
insert into r select 'any other name waits', pg_temp.up(11, '{"otherNames":"Ngozi"}') = 'ok' and (select changes ? 'otherNames' from pg_temp.req(11));
insert into r select 'a first photo is saved at once', pg_temp.up(11, '{}', pg_temp.pic(11,1)) = 'ok' and (select passport_path = pg_temp.pic(11,1) from pg_temp.app(11));
select pg_temp.be(2);
insert into r select 'the registrar approves without a proof', pg_temp.try(format('select public.admin_decide_profile_change(%L,true,null,false)', (pg_temp.req(10)).id)) = 'ok' and (select form_data->>'surname' = 'Garubba' and form_data->>'dob' = '2003-03-15' and passport_path = pg_temp.pic(10,1) from pg_temp.app(10));
select pg_temp.be(3); insert into r select 'finance is told the published dates', jsonb_typeof(public.academic_calendar_published()->'calendars') = 'array' and pg_temp.up(10, '{"address":"Mine now"}') like '42501%';
reset role;
insert into r select 'signed-out visitors cannot use the form, and the intake rule stays inside the database', not has_function_privilege('anon', 'public.student_update_profile(uuid,jsonb,text)', 'execute') and not has_function_privilege('authenticated', 'public.newer_open_intake(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.student_addition_block(uuid)', 'execute');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'v20.41 profile form checks failed'; end if; end $$;
rollback;
