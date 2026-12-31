-- V20.39: the coordinator's signature reaches every document that needs it, also those approved before it was saved. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean, got text) on commit drop; grant all on r to authenticated;
create temp table s(k text primary key, v jsonb) on commit drop; grant all on s to authenticated;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-000020390' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.pic(n int) returns text language sql immutable as $$ select 'data:image/png;base64,' || replace(encode(decode('89504e470d0a1a0a', 'hex') || convert_to(repeat('signature ' || n, 30), 'utf8'), 'base64'), E'\n', '') $$;
create function pg_temp.sig(n int) returns uuid language sql security definer as $$ select id from public.staff_signatures where staff_id = pg_temp.id('a', n) and retired_at is null $$;
create function pg_temp.docs(n int, k text) returns jsonb language sql security definer as $$ select public.document_signatures(pg_temp.id('c', n), k) $$;
grant execute on all functions in schema pg_temp to authenticated;
update public.portal_rules set calendar_required = false, signatures_required = false; delete from public.signatures_added; update public.staff_signatures set retired_at = now() where retired_at is null;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2039.test' from generate_series(1, 8) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Ade Admin','u1@v2039.test','administrator','approved'), (pg_temp.id('a',2),'Cole Coordinator','u2@v2039.test','academic','approved'), (pg_temp.id('a',3),'Rita Registrar','u3@v2039.test','registrar','approved'), (pg_temp.id('a',4),'Ola Officer','u4@v2039.test','exam_officer','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2039A','Revit','V2039',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1), 'V2039', 2037, 2, now() - interval '3 days', now() - interval '1 day', false);
insert into public.applications(id, user_id, intake_id, status, form_data) select pg_temp.id('c', n), pg_temp.id('a', n), pg_temp.id('b', 1), 'submitted', jsonb_build_object('surname', 'Student', 'firstName', 'S' || n) from generate_series(5, 7) n;
insert into public.application_courses(application_id, course_code, fee_ngn) select pg_temp.id('c', n), 'V2039A', 1000 from generate_series(5, 7) n;
-- Before any signature: an administrator admits two students, and the coordinator approves a result.
select pg_temp.be(1); set local role authenticated; select public.admin_set_admission(pg_temp.id('c', n), 'approved') from generate_series(5, 6) n; reset role;
insert into public.exam_results(application_id, course_code, attendance, ca, exams) values (pg_temp.id('c',5),'V2039A',30,20,20);
select pg_temp.be(2); set local role authenticated; select public.results_approve(array[(select id from public.exam_results where application_id = pg_temp.id('c',5))]); select public.results_publish(array[(select id from public.exam_results where application_id = pg_temp.id('c',5))]); reset role;
insert into public.document_issuance_reviews(application_id, document_key, academic_review_by, academic_review_at, registrar_approval_by, registrar_approval_at) values (pg_temp.id('c',5),'result_statement',pg_temp.id('a',2),now(),pg_temp.id('a',3),now());
insert into public.deferments(application_id, scope, reason_type, reason, status, decided_by, decided_at) values (pg_temp.id('c',6), (select (regexp_match(pg_get_constraintdef(oid), '''([a-z_]+)'''))[1] from pg_constraint where conrelid = 'public.deferments'::regclass and pg_get_constraintdef(oid) ~ 'scope' limit 1), 'other', 'Travel for work', 'approved', pg_temp.id('a',3), now());
select pg_temp.be(5); set local role authenticated; insert into s select 'before', public.my_full_result(); reset role;
insert into r select 'without a signature the documents have none', pg_temp.docs(5,'admission_letter')->0->>0 is null and pg_temp.docs(5,'result_statement')->0->>0 is null and (select v->'signatory' from s where k = 'before') = 'null', pg_temp.docs(5,'admission_letter')::text;
-- Another member of staff saves a signature: nobody else's documents take it.
select pg_temp.be(4); set local role authenticated; insert into s select 'officer', public.my_signature_save(pg_temp.pic(4), 'drawn'); reset role;
insert into r select 'an exam officer''s signature does not go on the coordinator''s approvals', (select v->>'added' from s where k = 'officer') = '0' and pg_temp.docs(5,'admission_letter')->0->>0 is null, (select v->>'added' from s where k = 'officer');
-- The coordinator uploads.
select pg_temp.be(2); set local role authenticated; insert into s select 'saved', public.my_signature_save(pg_temp.pic(2), 'uploaded'); reset role;
insert into r select 'five waiting records take the coordinator''s signature at once', (select v->>'added' from s where k = 'saved') = '5' and (select v->>'lead' from s where k = 'saved') = 'true', (select v->>'added' from s where k = 'saved');
insert into r select 'the admission letters', pg_temp.docs(5,'admission_letter')->0->>0 = pg_temp.sig(2)::text and pg_temp.docs(6,'admission_letter')->0->>0 = pg_temp.sig(2)::text, null;
insert into r select 'the deferment letter', pg_temp.docs(6,'deferment_letter')->0->>0 = pg_temp.sig(2)::text, pg_temp.docs(6,'deferment_letter')::text;
insert into r select 'the statement, with the registrar still second', pg_temp.docs(5,'result_statement')->0->>0 = pg_temp.sig(2)::text and pg_temp.docs(5,'result_statement')->1->>3 = 'Registrar' and jsonb_array_length(pg_temp.docs(5,'result_statement')) = 2, pg_temp.docs(5,'result_statement')::text;
select pg_temp.be(5); set local role authenticated; insert into s select 'after', public.my_full_result(); reset role;
insert into r select 'the result slip', (select v->'signatory'->>'name' from s where k = 'after') = 'Cole Coordinator' and (select v->'signatory'->>'image' from s where k = 'after') = pg_temp.pic(2), null;
insert into r select 'the approval stays valid and nothing is approved again', (select academic_review_at is not null and academic_signature is null from public.document_issuance_reviews where application_id = pg_temp.id('c',5)) and (select published_at is not null and approved_signature is null from public.exam_results where application_id = pg_temp.id('c',5)), null;
insert into r select 'it is in the activity log', exists (select 1 from public.audit_log where actor = pg_temp.id('a',2) and action = 'signature_added_to_documents' and note = '5 approved records'), null;
-- A new admission approved by someone else is signed by the coordinator from now on.
select pg_temp.be(1); set local role authenticated; select public.admin_set_admission(pg_temp.id('c',7), 'approved'); reset role;
insert into r select 'the next admission is signed by the coordinator', (select admission_signature from public.applications where id = pg_temp.id('c',7)) = pg_temp.sig(2), null;
-- A replaced signature leaves signed documents alone.
insert into s select 'first', to_jsonb(pg_temp.sig(2)); select pg_temp.be(2); set local role authenticated; insert into s select 'again', public.my_signature_save(pg_temp.pic(9), 'drawn'); reset role;
insert into r select 'a new signature does not change signed documents', (select v->>'added' from s where k = 'again') = '0' and pg_temp.docs(5,'admission_letter')->0->>0 = (select v #>> '{}' from s where k = 'first') and pg_temp.docs(7,'admission_letter')->0->>0 = (select v #>> '{}' from s where k = 'first'), null;
-- A result taken back loses it.
select pg_temp.be(1); set local role authenticated; select public.reopen_result_for_correction((select id from public.exam_results where application_id = pg_temp.id('c',5)), 'A mark was wrong'); reset role;
insert into r select 'a result taken back loses the added signature', not exists (select 1 from public.signatures_added where kind = 'result' and record in (select id::text from public.exam_results where application_id = pg_temp.id('c',5))), null;
insert into r select 'and its statement waits for a new review', pg_temp.docs(5,'result_statement') = '[]'::jsonb, pg_temp.docs(5,'result_statement')::text;
select pg_temp.be(5); set local role authenticated;
insert into r select 'nobody signed in can read or call any of it', pg_temp.try('select * from public.signatures_added') like '42501%' and pg_temp.try(format('select public.document_signatures(%L, %L)', pg_temp.id('c',5), 'admission_letter')) like '42501%' and pg_temp.try(format('select public.signature_add_waiting(%L)', pg_temp.id('a',2))) like '42501%' and pg_temp.try('select public.coordinator_signature()') like '42501%', null; reset role;
select case when ok then 'PASS ' else 'FAIL ' end || name || case when ok then '' else ' -> ' || coalesce(left(got, 600), '') end from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'v20.39 signature checks failed'; end if; end $$;
rollback;
