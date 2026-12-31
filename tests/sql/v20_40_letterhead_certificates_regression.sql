-- V20.40: contact details on the letterhead, and certificates approved by the Academic Coordinator. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop; grant all on r to public;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000041' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a', n), 'role', 'authenticated', 'aal', 'aal2')::text, true), set_config('request.jwt.claim.sub', pg_temp.id('a', n)::text, true), set_config('request.jwt.claim.role', 'authenticated', true); select null::void $$;
select set_config('ahct.calendar_publish', 'on', true); update public.portal_rules set calendar_required = false, signatures_required = false;
insert into auth.users(id, email) select pg_temp.id('a', n), 'v2041u' || n || '@example.test' from generate_series(1, 6) n;
delete from public.staff where id in (select pg_temp.id('a', n) from generate_series(1, 6) n);
insert into public.staff(id, email, full_name, role, status) values (pg_temp.id('a',1),'v2041u1@example.test','Admin','administrator','approved'), (pg_temp.id('a',2),'v2041u2@example.test','Cole Coordinator','academic','approved'), (pg_temp.id('a',3),'v2041u3@example.test','Registrar','registrar','approved');

-- letterhead
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone, contact_align, contact_layout, contact_hidden) values (pg_temp.id('d',1), 'Right', 'Sample Ltd', 'Training', 'Office 1', '0800', 'right', 'separate', '{phone,website}');
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true); perform public.ahct_publish_document_identity(pg_temp.id('d',1), pg_temp.id('a',1)); end $$;
insert into r select 'the choices are used on every document and slip', contact_align = 'right' and contact_layout = 'separate' and contact_hidden = '{phone,website}' and public.portal_exam_slip_identity() @> '{"contact_align":"right","contact_layout":"separate","contact_hidden":["phone","website"]}' from public.institution_document_identity where id;
do $$ begin perform public.ahct_delete_document_identity(pg_temp.id('d',1), pg_temp.id('a',1)); end $$;
insert into r select 'and stay when the design goes back to the AH default', contact_align = 'right' and contact_layout = 'separate' and contact_hidden = '{phone,website}' from public.institution_document_identity where id;
insert into r select 'only known choices are kept', pg_temp.try($q$update public.institution_document_identity set contact_align = 'top'$q$) like '23514%' and pg_temp.try($q$update public.institution_document_identity set contact_hidden = '{letterhead_name}'$q$) like '23514%' and pg_temp.try($q$update public.institution_document_identity set contact_layout = 'x'$q$) like '23514%';

-- certificates: students 4 (passed), 5 (one course without a result), 6 (nothing published)
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1), 'V2041 intake', 2041, 1, now() - interval '9 days', now() + interval '9 days', false), (pg_temp.id('b',2), 'V2041 next', 2041, 6, now() - interval '9 days', now() + interval '9 days', false);
insert into public.courses(code, name, category, fee_ngn) values ('V2041A', 'Drafting', 'Beginner', 1000), ('V2041B', 'Modelling', 'Beginner', 1000);
insert into public.profiles(id, full_name, email) select pg_temp.id('a', n), 'Student ' || n, 'v2041u' || n || '@example.test' from generate_series(4, 6) n on conflict (id) do update set full_name = excluded.full_name;
insert into public.applications(id, user_id, intake_id, status, admission_decision, student_id, form_data) select pg_temp.id('c', n), pg_temp.id('a', n), pg_temp.id('b',1), 'approved', 'approved', 'V2041-' || n, jsonb_build_object('firstName', 'Ada', 'surname', 'No' || n) from generate_series(4, 6) n;
insert into public.application_courses(application_id, course_code, fee_ngn) values (pg_temp.id('c',4), 'V2041A', 1000), (pg_temp.id('c',5), 'V2041A', 1000), (pg_temp.id('c',5), 'V2041B', 1000), (pg_temp.id('c',6), 'V2041A', 1000);
insert into public.exam_results(application_id, course_code, attendance, ca, exams, exam_obj, exam_prac, grading_model) select x.a, x.c, 36, 25, 27, 0, 0, 'attendance_ca_exams_40_30_30' from (values (pg_temp.id('c',4), 'V2041A'), (pg_temp.id('c',5), 'V2041A')) x(a, c);
create temp table ids as select id, application_id app from public.exam_results where course_code = 'V2041A'; grant all on ids to public;
select pg_temp.be(2); set local role authenticated;
select public.results_approve((select array_agg(id) from ids)), public.results_publish((select array_agg(id) from ids));
create temp table reg as select x->>'student_id' sid, x->>'state' state, x->>'reason' reason, x->>'document_id' doc from jsonb_array_elements(public.certificate_register()) x where x->>'student_id' like 'V2041-%'; grant all on reg to public;
insert into r select 'the list shows who is ready and why others wait', (select state from reg where sid = 'V2041-4') = 'ready' and (select state = 'waiting' and reason like '%every course%' from reg where sid = 'V2041-5') and not exists (select 1 from reg where sid = 'V2041-6'); reset role;
select pg_temp.be(1); set local role authenticated;
insert into r select 'an administrator reads the list but cannot approve or register a certificate', jsonb_array_length(public.certificate_register()) >= 2 and pg_temp.try(format('select public.admin_issue_certificates(array[%L::uuid])', pg_temp.id('c',4))) like '42501%' and pg_temp.try(format('select public.ahct_review_document_issuance(%L, %L, %L)', pg_temp.id('c',4), 'certificate', 'Seen the register')) like '42501%'
  and pg_temp.try(format('select public.register_student_document(%L, %L, %L, null, %L, %L)', pg_temp.id('a',4), 'Certificate', 'certificate', pg_temp.id('c',4), 'certificate')) like '%Only the Academic Coordinator%'; reset role;
select pg_temp.be(3); set local role authenticated;
insert into r select 'nor can the registrar', pg_temp.try(format('select public.admin_issue_certificates(array[%L::uuid])', pg_temp.id('c',4))) like '42501%' and pg_temp.try(format('select public.certificate_release(%L, %L)', pg_temp.id('c',4), 'x')) like '42501%'; reset role;
insert into r select 'nothing was given to the student so far', not exists (select 1 from public.student_documents where application_id = pg_temp.id('c',4) and document_type = 'certificate');
select pg_temp.be(4); set local role authenticated;
insert into r select 'a student cannot see the list', pg_temp.try('select public.certificate_register()') like '42501%'; reset role;
select pg_temp.be(2); set local role authenticated;
create temp table done as select public.admin_issue_certificates(array[pg_temp.id('c',4), pg_temp.id('c',5)]) v; grant all on done to public; reset role;
insert into r select 'the coordinator approves the ones that are ready; the others are named with the reason', jsonb_array_length(v->'issued') = 1 and v->'skipped'->0->>'reason' like '%every course%' from done;
insert into r select 'it is with the student at once, and the student is told', (select count(*) from public.student_documents where application_id = pg_temp.id('c',4) and document_key = 'certificate' and status = 'available') = 1 and (select count(*) from public.student_notifications where user_id = pg_temp.id('a',4) and title = 'Your certificate is ready') = 1;
insert into r select 'without a registrar step, and in the activity log', (select registrar_approval_at is null and academic_review_by = pg_temp.id('a',2) from public.document_issuance_reviews where application_id = pg_temp.id('c',4) and document_key = 'certificate') and exists (select 1 from public.audit_log where action = 'certificate_issued' and target = 'V2041-4' and actor = pg_temp.id('a',2));

-- a changed mark takes it back; a new approval gives a new one
update public.student_documents set metadata = metadata || '{"pdf_path":"x.pdf"}' where application_id = pg_temp.id('c',4) and document_type = 'certificate';
update public.exam_results set published_at = null where application_id = pg_temp.id('c',4);
insert into r select 'a mark that is taken back takes the certificate back', status = 'replaced' from public.student_documents where application_id = pg_temp.id('c',4) and document_type = 'certificate';
select pg_temp.be(2); set local role authenticated;
select public.results_approve((select array_agg(id) from ids where app = pg_temp.id('c',4))), public.results_publish((select array_agg(id) from ids where app = pg_temp.id('c',4)));
insert into r select 'and it waits for the coordinator again', x->>'state' = 'ready' from jsonb_array_elements(public.certificate_register()) x where x->>'student_id' = 'V2041-4';
select public.admin_issue_certificates(array[pg_temp.id('c',4)]); reset role;
insert into r select 'the new approval gives a new certificate; the old one stays in the record', count(*) = 2 and count(*) filter (where status = 'available' and document_key = 'certificate' and not metadata ? 'pdf_path') = 1 from public.student_documents where application_id = pg_temp.id('c',4) and document_type = 'certificate';

-- a second programme of the same student
insert into public.applications(id, user_id, intake_id, status, admission_decision, student_id, form_data) values (pg_temp.id('c',7), pg_temp.id('a',4), pg_temp.id('b',2), 'approved', 'approved', 'V2041-7', '{"firstName":"Ada","surname":"No4"}');
insert into public.application_courses(application_id, course_code, fee_ngn) values (pg_temp.id('c',7), 'V2041B', 1000);
insert into public.exam_results(application_id, course_code, attendance, ca, exams, exam_obj, exam_prac, grading_model) values (pg_temp.id('c',7), 'V2041B', 36, 25, 27, 0, 0, 'attendance_ca_exams_40_30_30');
insert into ids select id, application_id from public.exam_results where application_id = pg_temp.id('c',7);
select pg_temp.be(2); set local role authenticated;
select public.results_approve((select array_agg(id) from ids where app = pg_temp.id('c',7))), public.results_publish((select array_agg(id) from ids where app = pg_temp.id('c',7))); select public.admin_issue_certificates(array[pg_temp.id('c',7)]); reset role;
insert into r select 'a certificate from an earlier programme stays available beside the new one', count(*) filter (where status = 'available') = 2 and count(*) filter (where document_key = 'certificate' and application_id = pg_temp.id('c',7)) = 1 from public.student_documents where user_id = pg_temp.id('a',4) and document_type = 'certificate';
\ir ../../supabase/migrations/134_letterhead_contacts_and_certificates.sql
insert into r select 'the change can be applied twice', to_regprocedure('public.certificate_register()') is not null and not has_function_privilege('authenticated', 'public.certificate_release(uuid,text)', 'execute') and not has_function_privilege('anon', 'public.certificate_register()', 'execute');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'v20.40 letterhead and certificate checks failed'; end if; end $$;
rollback;
