-- V20.9: duplicate checks for both bulk uploads (100). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.p(rn int, em text, f text, l text, ph text, dob text default null) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('row_number', rn, 'email', em, 'data', jsonb_strip_nulls(jsonb_build_object('first_name', f, 'surname', l, 'phone', ph, 'date_of_birth', dob)))) $$;
create function pg_temp.one(rn int, sid text, nm text, a int, ok boolean default false) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('row', rn, 'student_id', sid, 'name', nm, 'course_code', 'V209A', 'attendance', a::text, 'ca', '20', 'exams', '20', 'confirmed', ok)) $$;

insert into auth.users(id, email) select ('00000000-0000-0000-0000-0000000009a' || n)::uuid, 'U' || n || '@v209.test' from generate_series(1, 6) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-0000000009a1','Admin Nine','u1@v209.test','administrator','approved');
insert into public.profiles(id, full_name, phone) values ('00000000-0000-0000-0000-0000000009a2','Zainab Okonjo','0801 777 0002'), ('00000000-0000-0000-0000-0000000009a3','Yemi Dantata','+2348017770003')
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;
insert into public.courses(code, name, category, fee_ngn) values ('V209A','Revit','V209',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values ('00000000-0000-0000-0000-0000000009b1','V209',2034,1,now() - interval '3 days',now() - interval '1 day',false);
insert into public.applications(id, user_id, intake_id, status, student_id, admission_decision, form_data) values
 ('00000000-0000-0000-0000-0000000009c1','00000000-0000-0000-0000-0000000009a2','00000000-0000-0000-0000-0000000009b1','submitted','V209-001','approved','{"surname":"Okonjo","firstName":"Zainab","phone":"08017770002","dob":"2001-02-03"}'),
 ('00000000-0000-0000-0000-0000000009c2','00000000-0000-0000-0000-0000000009a4','00000000-0000-0000-0000-0000000009b1','submitted','V209-002','approved','{"surname":"Bala","firstName":"Musa"}'),
 ('00000000-0000-0000-0000-0000000009c3','00000000-0000-0000-0000-0000000009a5','00000000-0000-0000-0000-0000000009b1','submitted','V209-003','approved','{"surname":"Musa","firstName":"Bala"}');
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) select ('00000000-0000-0000-0000-0000000009c' || n)::uuid, 'V209A', 1000, false from generate_series(1, 3) n;

insert into r select 'names and phone numbers are compared, not their spelling', public.person_name_key('O''Neil,  ADA') = public.person_name_key('ada oneil') and public.phone_key('0801 777-0002') = public.phone_key('+234 801 777 0002') and public.phone_key('8017770002') = public.phone_key('08017770002') and public.phone_key('12') is null;
insert into r select 'only the server may search for matches', not has_function_privilege('anon', 'public.bulk_registration_matches(jsonb,uuid)', 'execute') and not has_function_privilege('authenticated', 'public.bulk_registration_matches(jsonb,uuid)', 'execute') and has_function_privilege('service_role', 'public.bulk_registration_matches(jsonb,uuid)', 'execute');
set local role service_role;
create function pg_temp.m(j jsonb) returns text language sql as $$ select coalesce(public.bulk_registration_matches(j)->0->>'kind', 'none') || ' ' || coalesce(public.bulk_registration_matches(j)->0->>'reason', '') $$;
insert into r select 'a new person passes', pg_temp.m(pg_temp.p(2,'new@v209.test','Kemi','Balogun','08099990001')) = 'none ';
insert into r select 'the same email in any letter case is refused', pg_temp.m(pg_temp.p(2,'u6@v209.test','Kemi','Balogun','08099990001')) like 'block This email already belongs to%';
insert into r select 'the same person with another email is refused, by phone number', pg_temp.m(pg_temp.p(2,'other@v209.test','okonjo','Zainab','+234 801 777 0002')) = 'block Already registered: Zainab Okonjo (V209-001). Same name and phone number.';
insert into r select 'and by date of birth', pg_temp.m(pg_temp.p(2,'other@v209.test','Zainab','Okonjo','08099990001','2001-02-03')) like 'block %Same name and date of birth.';
insert into r select 'only the same name needs confirming', pg_temp.m(pg_temp.p(2,'other@v209.test','Zainab','Okonjo','08099990001','1999-01-01')) = 'confirm Same name as Zainab Okonjo (V209-001).';
insert into r select 'only the same phone number needs confirming (a parent''s number)', pg_temp.m(pg_temp.p(2,'other@v209.test','Kemi','Balogun','08017770003')) = 'confirm Same phone number as Yemi Dantata.';
insert into s select 'file', public.bulk_registration_matches(pg_temp.p(2,'a@v209.test','Kemi','Balogun','08099990001') || pg_temp.p(3,'b@v209.test','BALOGUN','kemi','8099990001') || pg_temp.p(4,'c@v209.test','Tolu','Ade','08099990009') || pg_temp.p(5,'C@v209.test','Sola','Oye','08099990010'));
insert into r select 'repeats inside the file are refused on every row they are on', (select jsonb_agg((x->>'row') || (x->>'kind') order by x->>'row') from s, jsonb_array_elements(v) x where k = 'file') = '["2block","3block","4block","5block"]' and (select v->0->>'reason' from s where k = 'file') = 'Same person as row 3 (BALOGUN kemi). Same name and phone number.' and (select v->2->>'reason' from s where k = 'file') = 'Same email as row 5 (Sola Oye).';
reset role;
insert into public.manual_import_batches(id, created_by, file_name, checksum, row_count) values ('00000000-0000-0000-0000-0000000009d1','00000000-0000-0000-0000-0000000009a1','t.csv','t',1);
insert into public.manual_import_rows(batch_id, row_number, source_reference, email, data, invited_user_id) values ('00000000-0000-0000-0000-0000000009d1',2,'P-1','u3@v209.test','{}','00000000-0000-0000-0000-0000000009a3');
insert into r select 'an upload is not compared with the accounts it created itself', public.bulk_registration_matches(pg_temp.p(2,'u3@v209.test','Yemi','Dantata','08017770003'), '00000000-0000-0000-0000-0000000009d1') = '[]';

-- Course results.
select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-0000000009a1' u) x;
set local role authenticated;
insert into s select 'twice', public.results_import(pg_temp.one(2,'V209-001','Okonjo Zainab',30) || pg_temp.one(3,'V209-002','Bala Musa',30,true) || pg_temp.one(7,' v209-001','Okonjo Zainab',10), true);
insert into r select 'a repeated student is refused on every row, and nothing is guessed', (select v->'counts'->>'error' = '2' and v->'rows'->0->>'message' = 'This student and course are in the file more than once (rows 2, 7). Keep one row.' and v->'rows'->2->>'state' = 'error' from s where k = 'twice') and not exists (select 1 from jsonb_array_elements(public.results_overview(null,'V209A')->'rows') x where x->>'student_id' = 'V209-001' and x->>'result_id' is not null);
insert into s select 'name', public.results_import(pg_temp.one(2,'V209-001','Someone Else',30));
insert into r select 'a name that does not match the Student ID must be confirmed', (select v->'rows'->0->>'state' = 'new' and v->'rows'->0->>'check' = 'The file says Someone Else, but this Student ID belongs to Okonjo Zainab.' from s where k = 'name');
insert into r select 'unconfirmed rows are not saved, even if the page is bypassed', public.results_import(pg_temp.one(2,'V209-001','Someone Else',30), true)->'rows'->0->>'message' like 'Not saved, because it was not confirmed.%' and not exists (select 1 from jsonb_array_elements(public.results_overview(null,'V209A')->'rows') x where x->>'student_id' = 'V209-001' and x->>'result_id' is not null);
insert into r select 'the same name in another order, with a middle name, or left out is fine', not (public.results_import(pg_temp.one(2,'V209-001','ZAINAB okonjo',30))->'rows'->0 ? 'check') and not (public.results_import(pg_temp.one(2,'V209-001','Okonjo Zainab Aisha',30))->'rows'->0 ? 'check') and not (public.results_import(pg_temp.one(2,'V209-001','',30))->'rows'->0 ? 'check');
insert into r select 'two students with one name on a course are pointed out', public.results_import(pg_temp.one(2,'V209-003','Musa Bala',30))->'rows'->0->>'check' like 'Another student on this course has the same name (V209-002).%';
insert into s select 'yes', public.results_import(pg_temp.one(2,'V209-001','Someone Else',30,true), true);
insert into r select 'a confirmed row is saved', (select v->'counts'->>'new' = '1' from s where k = 'yes');
insert into r select 'the same file again changes nothing and asks nothing', (select x->'counts'->>'same' = '1' and not (x->'rows'->0 ? 'check') from public.results_import(pg_temp.one(2,'V209-001','Someone Else',30), true) x);
reset role;
insert into r select 'the confirmation is in the activity log', exists (select 1 from public.audit_log where action = 'result_saved' and target like '%c1:V209A' and note like '%confirmed after this warning: The file says Someone Else%');

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.9 regression failures'; end if; end $$;
rollback;
