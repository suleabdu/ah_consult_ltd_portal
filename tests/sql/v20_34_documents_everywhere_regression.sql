-- V20.34: designs are deleted and put back with one click, earlier wording can be used again, withdrawn results are issued again (123). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000034' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int, p_role text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', p_role, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', p_role)::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.live() returns public.institution_document_identity language sql security definer as $$ select * from public.institution_document_identity where id $$;
create function pg_temp.p(n int) returns public.institution_document_identity_profiles language sql security definer as $$ select * from public.institution_document_identity_profiles where id = pg_temp.id('d', n) $$;
update public.portal_rules set calendar_required = false, signatures_required = false;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2034.test' from generate_series(1, 4) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Ada Admin','u1@v2034.test','administrator','approved'), (pg_temp.id('a',2),'Cole Coordinator','u2@v2034.test','academic','approved'), (pg_temp.id('a',3),'Reg Registrar','u3@v2034.test','registrar','approved');
insert into public.institution_document_identity_profiles(id, label, letterhead_name, organisation_name, postal_address, phone, stationery_style, accent_color)
  values (pg_temp.id('d',1),'Navy frame','AH Student Hub','AH Consult Ltd','1 Test Road','+234 800 000 0001','classic_frame','navy'), (pg_temp.id('d',2),'Spare','AH Student Hub','AH Consult Ltd','1 Test Road','+234 800 000 0001','modern_band','emerald');

-- ---------- designs ----------
select pg_temp.be(1);
insert into r select 'a signed-in person cannot delete a design directly', pg_temp.try(format('select public.ahct_delete_document_identity(%L,%L)', pg_temp.id('d',1), pg_temp.id('a',1))) like '%Restricted service action%';
select pg_temp.be(1, 'service_role');
select public.ahct_publish_document_identity(pg_temp.id('d',1), pg_temp.id('a',1));
insert into r select 'the chosen design is in use', (pg_temp.live()).stationery_style = 'classic_frame' and (pg_temp.p(1)).is_default;
insert into r select 'only an administrator may delete', pg_temp.try(format('select public.ahct_delete_document_identity(%L,%L)', pg_temp.id('d',2), pg_temp.id('a',2))) like '%Approved administrator required%';
insert into r select 'a spare design is deleted, nothing else changes', public.ahct_delete_document_identity(pg_temp.id('d',2), pg_temp.id('a',1))->>'switched' = 'false';
insert into r select 'it is only hidden, and the design in use stays', (pg_temp.p(2)).deleted_at is not null and (pg_temp.live()).stationery_style = 'classic_frame';
insert into r select 'a deleted design cannot be put in use by its id', pg_temp.try(format('select public.ahct_publish_document_identity(%L,%L)', pg_temp.id('d',2), pg_temp.id('a',1))) like '%was deleted%';
insert into r select 'undo puts it back, not in use', public.ahct_restore_document_identity(pg_temp.id('d',2), pg_temp.id('a',1))->>'in_use' = 'false';
insert into r select 'and it is listed again', (pg_temp.p(2)).deleted_at is null and not (pg_temp.p(2)).is_default;
insert into r select 'deleting the design in use goes back to the AH default', public.ahct_delete_document_identity(pg_temp.id('d',1), pg_temp.id('a',1))->>'switched' = 'true';
insert into r select 'with the same address and telephone', l.stationery_style = 'ah_consult_diagonal' and l.accent_color = 'brand_orange' and l.postal_address = '1 Test Road' and l.phone = '+234 800 000 0001' from pg_temp.live() l;
insert into r select 'one design is in use', count(*) = 1 from public.institution_document_identity_profiles where is_default;
insert into r select 'undo puts it back in use', public.ahct_restore_document_identity(pg_temp.id('d',1), pg_temp.id('a',1))->>'in_use' = 'true';
insert into r select 'and removes the stand-in', (pg_temp.live()).stationery_style = 'classic_frame' and count(*) filter (where label = 'AH default design') = 0 and count(*) filter (where is_default) = 1 from public.institution_document_identity_profiles;
insert into r select 'undo a second time is refused', pg_temp.try(format('select public.ahct_restore_document_identity(%L,%L)', pg_temp.id('d',1), pg_temp.id('a',1))) like '%no longer be put back%';
do $$ begin perform public.ahct_delete_document_identity(pg_temp.id('d',1), pg_temp.id('a',1)); perform public.ahct_publish_document_identity(pg_temp.id('d',2), pg_temp.id('a',1)); perform public.ahct_restore_document_identity(pg_temp.id('d',1), pg_temp.id('a',1)); end $$;
insert into r select 'a late undo does not replace a newer choice', (pg_temp.live()).stationery_style = 'modern_band' and (pg_temp.p(1)).deleted_at is null and not (pg_temp.p(1)).is_default;
insert into r select 'the activity log has the deletions', count(*) = 3 from public.audit_log where action = 'document_design_deleted' and actor = pg_temp.id('a',1);

-- ---------- wording ----------
select pg_temp.be(1); set local role authenticated;
select public.admin_update_document_template('admission_letter','','First wording for {{student_name}}','Ada','Registrar','');
select public.admin_update_document_template('admission_letter','','Second wording','Ada','Registrar','');
create temp table w as select x->>'version' v, x->>'body_text' b, (x->>'current')::boolean c from jsonb_array_elements(public.document_wording_versions('admission_letter')) x;
insert into r select 'earlier wording is listed with its text', exists(select 1 from w where b = 'Second wording' and c) and exists(select 1 from w where b like 'First wording%' and not c);
insert into r select 'an earlier wording goes with one click', public.document_wording_remove('admission_letter', (select v::int from w where b like 'First wording%'));
insert into r select 'and is no longer listed', public.document_wording_versions('admission_letter')::text not like '%First wording%';
insert into r select 'undo puts the wording back', public.document_wording_remove('admission_letter', (select v::int from w where b like 'First wording%'), true);
insert into r select 'and it is listed as before', public.document_wording_versions('admission_letter')::text like '%First wording%';
insert into r select 'the wording in use cannot be removed', pg_temp.try(format('select public.document_wording_remove(%L,%s)', 'admission_letter', (select v from w where c))) like '23514%';
reset role; select pg_temp.be(2); set local role authenticated;
insert into r select 'a coordinator cannot read or remove wording here', pg_temp.try($q$select public.document_wording_versions('admission_letter')$q$) like '42501%' and pg_temp.try($q$select public.document_wording_remove('admission_letter',1)$q$) like '42501%';
insert into r select 'nor call the helper that makes room for a new issue', pg_temp.try(format('select public.document_make_room(%L,%L)', pg_temp.id('c',1), 'result_statement')) like '42501%';
reset role;

-- ---------- a withdrawn statement is issued again ----------
insert into public.courses(code, name, category, fee_ngn) values ('V2034A','Revit Beginner','V2034',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2034',2038,1,now() - interval '3 days',now() + interval '20 days',true);
insert into public.applications(id, user_id, intake_id, status, pay_reference, total_ngn, form_data, submitted_at, admission_decision, student_id) values (pg_temp.id('c',1), pg_temp.id('a',4), pg_temp.id('b',1), 'approved', 'V2034-1', 1000, '{}', now(), 'approved', 'V2034-001');
insert into public.student_documents(user_id, application_id, title, document_type, status, document_key, issued_at, metadata)
  values (pg_temp.id('a',4), pg_temp.id('c',1), 'Academic Result Statement', 'result', 'replaced', 'result_statement', now(), '{"pdf_path":"x/1.pdf"}');
select public.document_make_room(pg_temp.id('c',1), 'result_statement');
insert into r select 'the withdrawn statement keeps its record under another key', count(*) = 1 from public.student_documents where application_id = pg_temp.id('c',1) and document_key like 'result_statement:replaced:%' and metadata->>'pdf_path' = 'x/1.pdf';
insert into r select 'so a new one can be issued', pg_temp.try(format('insert into public.student_documents(user_id, application_id, title, document_type, status, document_key) values (%L,%L,%L,%L,%L,%L)', pg_temp.id('a',4), pg_temp.id('c',1), 'Academic Result Statement', 'result', 'available', 'result_statement')) = 'ok';
select public.document_make_room(pg_temp.id('c',1), 'result_statement');
insert into r select 'a statement that is still good is left alone', count(*) = 1 from public.student_documents where application_id = pg_temp.id('c',1) and document_key = 'result_statement' and status = 'available';
insert into r select 'both ways of issuing results make room first', count(*) = 2 from pg_proc where proname in ('admin_issue_academic_records','admin_issue_result_statements') and pg_get_functiondef(oid) like '%document_make_room%';
insert into r select 'a document can hold one copy for each look', pg_get_constraintdef(oid) = 'PRIMARY KEY (document_id, look)' from pg_constraint where conname = 'document_style_reprints_pkey';

-- ---------- the Students list ----------
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values (pg_temp.id('c',1),'V2034A',1000,false);
select pg_temp.be(3); set local role authenticated;
insert into r select 'a registrar sees the fee owed and the documents issued (letter and statement)', exists(select 1 from jsonb_array_elements(public.admin_students_overview()) x where x->>'id' = pg_temp.id('c',1)::text and (x->>'owed')::int = 1000 and (x->>'documents')::int = 2 and (x->>'total')::int = 0);
reset role; select pg_temp.be(4); set local role authenticated;
insert into r select 'a student cannot read the list', pg_temp.try('select public.admin_students_overview()') like '42501%'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.34 documents test failed'; end if; end $$;
rollback;
