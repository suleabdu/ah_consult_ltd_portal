-- V20.37: students change their contact details at once and ask the office for the rest (128). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v text); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000037' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.app(n int) returns public.applications language sql security definer as $$ select * from public.applications where id = pg_temp.id('c', n) $$;
create function pg_temp.doc(n int) returns jsonb language sql security definer as $$ select metadata from public.student_documents where id = pg_temp.id('d', n) $$;
create function pg_temp.ask(n int, ch jsonb, proof text, photo text) returns text language sql as $$ select pg_temp.try(format('select public.student_ask_profile_change(%L,%L,%L,%L,%L)', pg_temp.id('c', n), ch, 'My name was misspelt', proof, photo)) $$;
create function pg_temp.req(n int) returns uuid language sql security definer as $$ select id from public.profile_changes where user_id = pg_temp.id('a', n) and kind = 'identity' order by created_at desc, (status = 'pending') desc limit 1 $$;
create function pg_temp.decide(n int, yes boolean, note text, again boolean) returns text language sql as $$ select pg_temp.try(format('select public.admin_decide_profile_change(%L,%L,%L,%L)', pg_temp.req(n), yes, note, again)) $$;
create function pg_temp.proof(n int, k int) returns text language sql immutable as $$ select pg_temp.id('a', n) || '/proof-17000000000' || lpad(k::text, 2, '0') || '.pdf' $$;
create function pg_temp.pic(n int, k int) returns text language sql immutable as $$ select pg_temp.id('a', n) || '/' || pg_temp.id('c', n) || '/change-17000000000' || lpad(k::text, 2, '0') || '.jpg' $$;

insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2037.test' from generate_series(1, 12) n;
insert into public.profiles(id, full_name, phone, email) select pg_temp.id('a', n), 'Hauwa Garbba', '+2348030000001', 'u' || n || '@v2037.test' from generate_series(1, 12) n on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, email = excluded.email;
insert into public.staff_roles(code, name, description, is_system) values ('desk37', 'Desk', 'Test', false);
insert into public.role_permissions(role, module, level) values ('desk37', 'applications', 'write');
insert into public.role_action_restrictions(role, action) values ('desk37', 'applications.profile_changes');
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin','u1@v2037.test','administrator','approved'), (pg_temp.id('a',2),'Registrar','u2@v2037.test','registrar','approved'),
  (pg_temp.id('a',3),'Finance','u3@v2037.test','finance','approved'), (pg_temp.id('a',4),'Desk','u4@v2037.test','desk37','approved') on conflict (id) do update set role = excluded.role, status = excluded.status;
insert into public.intakes(id, label, year, month, opens_at) values (pg_temp.id('b',1), 'V2037', 2037, 7, now());
insert into public.applications(id, user_id, intake_id, status, admission_decision, student_id, passport_path, form_data) select pg_temp.id('c', n), pg_temp.id('a', n), pg_temp.id('b',1), case when n = 12 then 'submitted' else 'approved' end, case when n = 12 then 'pending' else 'approved' end,
  case when n < 12 then 'V2037-' || n end, pg_temp.id('a', n) || '/old.jpg', '{"firstName":"Hauwa","surname":"Garbba","otherNames":"","phone":"+2348030000001","dob":"2003-03-14","gender":"Female","address":"1 Old Road","state":"Bauchi"}' from generate_series(10, 12) n;
delete from public.student_documents where user_id = pg_temp.id('a',10);
insert into public.student_documents(id, user_id, application_id, title, document_type, document_key, status, issued_at, metadata) values
  (pg_temp.id('d',1), pg_temp.id('a',10), pg_temp.id('c',10), 'Letter', 'admission_letter', 'admission_letter', 'available', now(), '{"pdf_path":"x/1.pdf","sha256":"abc","look":"1","facts":{"name":"Hauwa Garbba","form":{"dob":"2003-03-14","gender":"Female"},"program":"P"}}'),
  (pg_temp.id('d',2), pg_temp.id('a',10), pg_temp.id('c',10), 'Older', 'result_statement', 'result_statement', 'available', now(), '{"pdf_path":"x/2.pdf","sha256":"def"}'),
  (pg_temp.id('d',3), pg_temp.id('a',10), pg_temp.id('c',10), 'Not made yet', 'certificate', 'certificate', 'available', null, '{}');
insert into storage.objects(bucket_id, name) values ('passports', pg_temp.pic(10,1)), ('profile-proofs', pg_temp.proof(10,1)), ('profile-proofs', pg_temp.proof(10,2)), ('profile-proofs', pg_temp.proof(10,3)), ('profile-proofs', pg_temp.proof(11,1));

set local role authenticated;
-- contact details
select pg_temp.be(10); insert into s select 'saved', public.student_save_contact(pg_temp.id('c',10), '{"phone":"0803 111 2222","whatsapp":"08031112222","address":"  12  Sample Road ","state":"Bauchi","surname":"Hacker","email":"x@y.z"}')::text;
insert into r select 'contact details are saved at once, cleaned', (select form_data->>'phone' = '+2348031112222' and form_data->>'address' = '12 Sample Road' and form_data->>'surname' = 'Garbba' and not form_data ? 'email' from pg_temp.app(10));
insert into r select 'only what changed is recorded, with old and new', (select v::jsonb ?& array['phone','whatsapp','address'] and not v::jsonb ? 'state' and v::jsonb->'phone' = '["+2348030000001","+2348031112222"]' from s where k = 'saved');
insert into r select 'the student sees the WhatsApp number', public.my_profile_changes()->>'whatsapp' = '+2348031112222';
insert into r select 'a wrong phone number is refused', pg_temp.try(format('select public.student_save_contact(%L,%L)', pg_temp.id('c',10), '{"phone":"12345"}')) like '22023%';
insert into r select 'an empty phone number is refused', pg_temp.try(format('select public.student_save_contact(%L,%L)', pg_temp.id('c',10), '{"phone":""}')) like '22023%';
insert into r select 'nobody changes the record of another student', pg_temp.try(format('select public.student_save_contact(%L,%L)', pg_temp.id('c',11), '{"address":"Mine now"}')) like '42501%';
select pg_temp.be(12); insert into r select 'an applicant uses the form instead', pg_temp.try(format('select public.student_save_contact(%L,%L)', pg_temp.id('c',12), '{"address":"New Road"}')) like '42501%';
-- asking
select pg_temp.be(10);
insert into r select 'a name needs a proof', pg_temp.ask(10, '{"surname":"Garba"}', null, null) like '22023%proof%';
insert into r select 'a request must change something', pg_temp.ask(10, '{"surname":"Garbba"}', pg_temp.proof(10,1), null) like '22023 Nothing%';
insert into r select 'a child''s birth date is refused', pg_temp.ask(10, jsonb_build_object('dob', (current_date - 3650)::text), pg_temp.proof(10,1), null) like '22023%';
insert into r select 'a name holds letters only', pg_temp.ask(10, '{"surname":"<b>Garba"}', pg_temp.proof(10,1), null) like '22023%';
insert into r select 'the proof of another student is refused', pg_temp.ask(10, '{"surname":"Garba"}', pg_temp.proof(11,1), null) like '22023%';
insert into r select 'a photo that never arrived is refused', pg_temp.ask(10, '{}', null, pg_temp.pic(10,9)) like '22023%';
insert into r select 'files go only to the student''s own place', public.profile_changes_file_ok('profile-proofs', pg_temp.proof(10,8)) and public.profile_changes_file_ok('passports', pg_temp.pic(10,8)) and not public.profile_changes_file_ok('profile-proofs', pg_temp.proof(11,8)) and not public.profile_changes_file_ok('passports', pg_temp.pic(11,8)) and not public.profile_changes_file_ok('passports', pg_temp.id('a',10) || '/' || pg_temp.id('c',10) || '/photo-1700000000001.jpg') and not public.can_write_passport(pg_temp.pic(10,1));
insert into r select 'a request is sent', pg_temp.ask(10, '{"surname":"Garba","dob":"2003-03-15"}', pg_temp.proof(10,1), pg_temp.pic(10,1)) = 'ok';
insert into r select 'nothing changes before the decision', (select form_data->>'surname' = 'Garbba' and passport_path like '%/old.jpg' from pg_temp.app(10));
insert into r select 'one request at a time', pg_temp.ask(10, '{"surname":"Garb"}', pg_temp.proof(10,2), null) like '22023 You already%';
insert into r select 'a proof in use stays', not public.profile_proof_removable(pg_temp.proof(10,1)) and public.profile_proof_removable(pg_temp.proof(10,2)) and not public.profile_proof_removable(pg_temp.proof(11,1));
insert into r select 'the table itself is closed', pg_temp.try('select * from public.profile_changes') like '42501%' and pg_temp.try('update public.profile_change_switch set open = false') like '42501%';
insert into r select 'a student cannot decide or see the list', pg_temp.decide(10, true, null, false) like '42501%' and pg_temp.try('select public.admin_profile_changes()') like '42501%' and public.profile_changes_waiting() is null;
select pg_temp.be(11); insert into r select 'another student cannot withdraw it', pg_temp.try(format('select public.student_withdraw_profile_change(%L)', pg_temp.req(10))) like '22023%';
-- who decides
select pg_temp.be(3); insert into r select 'finance cannot decide', pg_temp.decide(10, true, null, false) like '42501%' and public.profile_changes_waiting() is null;
select pg_temp.be(4); insert into r select 'another role with applications waits for the administrator', not public.profile_changes_can();
select pg_temp.be(1); insert into r select 'the administrator can pass it on', pg_temp.try($q$select public.admin_set_role_action_restrictions('desk37', '{}')$q$) = 'ok';
select pg_temp.be(4); insert into r select 'and then that role can', public.profile_changes_can() and public.profile_changes_waiting() = 1;
select pg_temp.be(1); insert into r select 'and take it back', pg_temp.try($q$select public.admin_set_role_action_restrictions('desk37', '{applications.profile_changes}')$q$) = 'ok' and pg_temp.try($q$select public.admin_set_role_hidden_tabs('desk37', '{admin.profileChanges}')$q$) = 'ok';
select pg_temp.be(4); insert into r select 'taken back', not public.profile_changes_can();
-- refusing
select pg_temp.be(2);
insert into r select 'the list shows what is asked', (select x->>'proof' = pg_temp.proof(10,1) and (x->>'documents')::int = 2 and x->'changes'->'surname' = '["Garbba","Garba"]' from jsonb_array_elements(public.admin_profile_changes()->'items') x where x->>'status' = 'pending' and x->>'student_id' = 'V2037-10');
insert into r select 'the saved contact change is listed too', exists (select 1 from jsonb_array_elements(public.admin_profile_changes()->'items') x where x->>'status' = 'saved' and x->>'student_id' = 'V2037-10');
insert into r select 'a refusal needs a reason', pg_temp.decide(10, false, ' ', false) like '22023%';
insert into r select 'the registrar can refuse', pg_temp.decide(10, false, 'The ID is not clear', false) = 'ok' and (select form_data->>'surname' = 'Garbba' from pg_temp.app(10));
insert into r select 'an answered request cannot be answered again', pg_temp.decide(10, true, null, false) like '22023%';
insert into r select 'the office can remove the proof afterwards', public.profile_proof_removable(pg_temp.proof(10,1));
reset role; insert into r select 'files that are not needed wait to be removed', (select count(*) = 2 from public.file_cleanup_queue where path in (pg_temp.proof(10,1), pg_temp.pic(10,1))); insert into storage.objects(bucket_id, name) values ('passports', pg_temp.pic(10,2));
insert into r select 'the student is told', exists (select 1 from public.student_notifications where user_id = pg_temp.id('a',10) and message like '%The ID is not clear%'); set local role authenticated;
-- approving without issuing again
select pg_temp.be(10); insert into r select 'asked again', pg_temp.ask(10, '{"surname":"Garba"}', pg_temp.proof(10,2), pg_temp.pic(10,2)) = 'ok';
select pg_temp.be(2); insert into r select 'approved', pg_temp.decide(10, true, null, false) = 'ok';
insert into r select 'the record carries the new name and photo', (select form_data->>'surname' = 'Garba' and form_data->>'address' = '12 Sample Road' and passport_path = pg_temp.pic(10,2) from pg_temp.app(10));
insert into r select 'issued documents keep the old details', pg_temp.doc(1)->'facts'->>'name' = 'Hauwa Garbba' and pg_temp.doc(2)->'held'->>'name' = 'Hauwa Garbba' and pg_temp.doc(2)->'held'->>'photo' like '%/old.jpg' and pg_temp.doc(1)->>'details_revision' is null and not pg_temp.doc(3) ? 'held';
insert into r select 'the checker names what is printed', public.verify_document_code(pg_temp.id('d',2)::text)->>'name' = 'Garbba H.';
-- approving and issuing again
select pg_temp.be(10); insert into r select 'and once more', pg_temp.ask(10, '{"surname":"Garuba","gender":"Male"}', pg_temp.proof(10,3), null) = 'ok';
select pg_temp.be(1); insert into r select 'approved with new documents', pg_temp.decide(10, true, null, true) = 'ok';
insert into r select 'issued documents carry the new details, the first PDF stays', pg_temp.doc(1)->'facts'->>'name' = 'Hauwa Garuba' and pg_temp.doc(1)->'facts'->'form'->>'gender' = 'Male' and pg_temp.doc(1)->'facts'->>'program' = 'P' and not pg_temp.doc(2) ? 'held' and pg_temp.doc(2)->>'details_revision' = '1' and pg_temp.doc(1)->>'sha256' = 'abc' and pg_temp.doc(1)->>'pdf_path' = 'x/1.pdf';
insert into r select 'the checker follows', public.verify_document_code(pg_temp.id('d',2)::text)->>'name' = 'Garuba H.';
-- withdrawing and the switch
reset role; insert into storage.objects(bucket_id, name) values ('profile-proofs', pg_temp.proof(10,4)); set local role authenticated;
select pg_temp.be(10); insert into r select 'a student can withdraw', pg_temp.ask(10, '{"surname":"Garba"}', pg_temp.proof(10,4), null) = 'ok' and pg_temp.try(format('select public.student_withdraw_profile_change(%L)', pg_temp.req(10))) = 'ok';
insert into r select 'only an administrator has the switch', pg_temp.try('select public.admin_profile_changes_switch(false)') like '42501%';
select pg_temp.be(2); insert into r select 'not the registrar', pg_temp.try('select public.admin_profile_changes_switch(false)') like '42501%';
select pg_temp.be(1); insert into r select 'switched off', public.admin_profile_changes_switch(false) = false;
select pg_temp.be(10); insert into r select 'then nothing can be changed or sent', pg_temp.try(format('select public.student_save_contact(%L,%L)', pg_temp.id('c',10), '{"address":"Another Road"}')) like '42501%' and pg_temp.ask(10, '{"surname":"Garb"}', pg_temp.proof(10,4), null) like '42501%' and not public.profile_changes_file_ok('profile-proofs', pg_temp.proof(10,8));
reset role;
insert into r select 'the name follows into the account', (select full_name = 'Hauwa Garuba' and phone = '+2348031112222' from public.profiles where id = pg_temp.id('a',10));
insert into r select 'the activity log names fields, not the details', (select count(*) >= 6 and bool_and(coalesce(note, '') !~ 'Garb|\+234|Sample Road') from public.audit_log where target = 'V2037-10' and action like 'profile_%');
insert into r select 'visitors have no access', not has_function_privilege('anon', 'public.my_profile_changes()', 'execute') and not has_function_privilege('anon', 'public.admin_decide_profile_change(uuid,boolean,text,boolean)', 'execute') and not has_table_privilege('authenticated', 'public.profile_changes', 'select');
insert into r select 'a birth date cannot be emptied', pg_temp.try(format('update public.applications set form_data = form_data || ''{"dob":""}'' where id = %L', pg_temp.id('c',11))) like '%16 years%';
set local session_replication_role = replica; update public.applications set form_data = form_data || '{"dob":""}' where id = pg_temp.id('c',11); set local session_replication_role = origin;
insert into r select 'an old record without a birth date can still be saved', pg_temp.try(format('update public.applications set form_data = form_data || ''{"address":"2 New Road"}'' where id = %L', pg_temp.id('c',11))) = 'ok';
insert into r select 'a student''s copy of the records includes the requests', pg_get_functiondef('public.my_data_export()'::regprocedure) like '%''profile_changes''%';
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.37 profile change failures'; end if; end $$;
rollback;
