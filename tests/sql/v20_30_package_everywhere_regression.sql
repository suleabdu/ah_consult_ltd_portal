-- V20.30: one price rule for online applications, bulk upload and Add a student, with the Full Package and extra courses (115). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000030' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.p(pk text, c text, x text default '') returns jsonb language sql security definer as $$ select public.price_courses(pk, string_to_array(c, ','), string_to_array(x, ',')) $$;
create function pg_temp.app(n int) returns public.applications language sql security definer as $$ select * from public.applications where user_id = pg_temp.id('a', n) order by created_at desc limit 1 $$;
create function pg_temp.fees(n int) returns text language sql security definer as $$ select string_agg(course_code || '=' || fee_ngn, ' ' order by course_code) from public.application_courses where application_id = (pg_temp.app(n)).id $$;

update public.courses set in_full_package = false; delete from public.payment_providers;
insert into auth.users(id, email, encrypted_password) select pg_temp.id('a', n), 'u' || n || '@v2030.test', null from generate_series(1, 9) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin','u1@v2030.test','administrator','approved');
insert into public.profiles(id, full_name, email) select id, 'Person', email from auth.users where email like '%@v2030.test' on conflict (id) do update set email = excluded.email;
insert into public.courses(code, name, category, fee_ngn, is_active, workflow_status, in_full_package) values ('V30A1','Cad','V30 A',20000,true,'published',true), ('V30A2','Revit','V30 A',21000,true,'published',true),
  ('V30B1','Cad 2','V30 B',30000,true,'published',true), ('V30C1','Cad 3','V30 C',60000,true,'published',true), ('V30C2','Revit 3','V30 C',61000,true,'published',true), ('V30X','Outside','V30 X',5000,true,'published',false), ('V30D','Hidden','V30 D',1,true,'draft',true);
insert into public.packages(code, name, fee_ngn, max_courses, is_active) values ('V30P','Full Test',100000,null,true), ('V30OLD','Old',1,null,false), ('V30TWO','Two Test',50000,2,true);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2030',2037,2,now() - interval '9 days',now() + interval '30 days',true);

-- The price rule
insert into r select 'courses alone cost their own fees, however the codes are typed', pg_temp.p(null, ' v30a1 ,V30B1,V30A1')->>'total' = '50000' and pg_temp.p('', 'V30A1')->>'package' is null;
insert into r select 'the package costs one fee for one course from every category', pg_temp.p('v30p', 'V30A1,V30B1,V30C1') @> '{"ok":true,"total":100000,"package":"V30P"}';
insert into r select 'an extra course from a category already covered is charged at its own fee', pg_temp.p('V30P', 'V30A1,V30B1,V30C1', 'V30C2') @> '{"ok":true,"total":161000,"lines":[{"course_code":"V30C2","fee_ngn":61000,"extra":true},{"course_code":"V30C1","fee_ngn":0,"extra":false}]}';
insert into r select 'an extra course may come from outside the package', pg_temp.p('V30P', 'V30A1,V30B1,V30C1', 'V30X')->>'total' = '105000';
insert into r select 'a missing category is named', pg_temp.p('V30P', 'V30A1,V30B1')->>'reason' = 'The Full Test needs 3 courses, one from each category. Choose one from: V30 C.';
insert into r select 'two from one category are refused, with what to do', pg_temp.p('V30P', 'V30A1,V30B1,V30C1,V30C2')->>'reason' like '%more than one from V30 C (V30C1, V30C2). Keep one and make the other an extra course.';
insert into r select 'a course outside the package, a hidden course and an old package are refused', pg_temp.p('V30P', 'V30A1,V30B1,V30X')->>'reason' = 'Not part of the Full Test: V30X.' and pg_temp.p(null, 'V30D')->>'reason' = 'Not a published course: V30D.' and pg_temp.p('V30OLD', 'V30A1')->>'reason' = 'This package is unavailable.';
insert into r select 'the same course cannot be both, and extras need a package', pg_temp.p('V30P', 'V30A1,V30B1,V30C1', 'V30C1')->>'reason' like 'Listed twice%' and pg_temp.p(null, 'V30A1', 'V30B1')->>'reason' like 'Extra courses go with%' and pg_temp.p('V30P', '')->>'reason' = 'Choose at least one course.';
insert into r select 'a package limited to two courses needs two and takes no third', pg_temp.p('V30TWO', 'V30A1,V30C1')->>'total' = '50000' and pg_temp.p('V30TWO', 'V30A1')->>'ok' = 'false' and pg_temp.p('V30TWO', 'V30A1,V30B1,V30C1')->>'reason' like '%covers 2 courses%';
insert into r select 'a whole file is priced in order', public.price_course_rows('[{"courses":["V30A1"]},{"package":"V30P","courses":["V30A1"],"extra":[]},{"package":"V30P","courses":["V30A1","V30B1","V30C1"],"extra":["V30A2"]}]') @> '[{"total":20000}]' and public.price_course_rows('[{"courses":["V30A1"]},{"package":"V30P","courses":["V30A1"]}]')->1->>'ok' = 'false';

-- Add a student
create function pg_temp.add(who int, x jsonb) returns text language sql as $$ select pg_temp.try(format('select public.office_add_student(%L,%L,%L)', pg_temp.id('a', 1), pg_temp.id('a', who),
  jsonb_build_object('first_name','Ada','surname','Bello' || who,'email','u' || who || '@v2030.test','phone','0803000000' || who,'intake_id',pg_temp.id('b',1),'courses','["V30A1","V30B1","V30C1"]'::jsonb,'payment','{"state":"owes"}'::jsonb,'admit',true) || x)) $$;
set local role service_role;
insert into r select 'the office adds a student on the package with an extra course', pg_temp.add(2, '{"package":"V30P","extra":["V30C2"]}') = 'ok' and (pg_temp.app(2)).package_code = 'V30P' and (pg_temp.app(2)).total_ngn = 161000 and pg_temp.fees(2) = 'V30A1=0 V30B1=0 V30C1=0 V30C2=61000';
insert into r select 'an incomplete package is refused and leaves nothing', pg_temp.add(3, '{"package":"V30P","courses":["V30A1"]}') like '22023 The Full Test needs 3%' and (pg_temp.app(3)).id is null;
insert into r select 'without a package nothing changed', pg_temp.add(3, '{}') = 'ok' and (pg_temp.app(3)).package_code is null and (pg_temp.app(3)).total_ngn = 110000;
reset role;
insert into r select 'what is owed includes the extra course', (select owed = 161000 from public.fee_balance((pg_temp.app(2)).id));
insert into r select 'the record says which package', exists (select 1 from public.audit_log where action = 'student.added_by_office' and target = (pg_temp.app(2)).id::text and note like '%V30C2 (Full Test); fee NGN 161000%');

-- Bulk upload
insert into public.manual_import_batches(id, created_by, file_name, checksum, row_count, status) values (pg_temp.id('c',1), pg_temp.id('a',1), 'x.xlsx', repeat('a',64), 3, 'processing');
insert into public.manual_import_rows(batch_id, row_number, source_reference, email, data, status, invited_user_id) select pg_temp.id('c',1), n, 'V30-' || n, 'u' || n || '@v2030.test', jsonb_build_object('first_name','Obi','surname','Row' || n,'phone','0804000000' || n,'intake_id',pg_temp.id('b',1)) || x, 'invited', pg_temp.id('a',n)
  from (values (5, '{"package":"V30P","course_codes":["V30A2","V30B1","V30C1"],"extra_codes":["V30C2"]}'::jsonb), (6, '{"course_codes":["V30A1"]}'), (7, '{"package":"V30P","course_codes":["V30A2","V30B1"]}')) v(n, x);
set local role service_role;
create function pg_temp.imp(n int) returns text language sql as $$ select pg_temp.try(format('select public.ahct_import_application_row(%L,%s,%L,%L)', pg_temp.id('c',1), n, pg_temp.id('a',n), pg_temp.id('a',1))) $$;
insert into r select 'a package row is imported unpaid at the package price plus the extra course', pg_temp.imp(5) = 'ok' and (pg_temp.app(5)).package_code = 'V30P' and (pg_temp.app(5)).total_ngn = 161000 and (pg_temp.app(5)).status = 'draft' and pg_temp.fees(5) = 'V30A2=0 V30B1=0 V30C1=0 V30C2=61000';
insert into r select 'a row staged before this update still works', pg_temp.imp(6) = 'ok' and (pg_temp.app(6)).package_code is null and (pg_temp.app(6)).total_ngn = 20000;
insert into r select 'an incomplete package row is not created', pg_temp.imp(7) like '%needs 3 courses%' and (pg_temp.app(7)).id is null;
reset role; set local role authenticated;
insert into r select 'the page cannot ask for prices directly', pg_temp.try('select public.price_courses(null, array[''V30A1''])') like '42501%' and pg_temp.try('select public.price_course_rows(''[]'')') like '42501%';
reset role;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ declare n int; begin select count(*) into n from r where ok is distinct from true; if n > 0 then raise exception '% checks failed', n; end if; end $$;
rollback;
