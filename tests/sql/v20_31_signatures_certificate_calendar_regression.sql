-- V20.31: signatures on approval, certificate of completion, printed codes (116) and the calendar that academic work follows (117). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000031' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.res(c text) returns public.exam_results language sql security definer as $$ select * from public.exam_results where application_id = pg_temp.id('c', 1) and course_code = c $$;
create function pg_temp.app() returns public.applications language sql security definer as $$ select * from public.applications where id = pg_temp.id('c', 1) $$;
create function pg_temp.pic(n int) returns text language sql immutable as $$ select 'data:image/png;base64,' || replace(encode(decode('89504e470d0a1a0a', 'hex') || decode(repeat(lpad(to_hex(n), 2, '0'), 300), 'hex'), 'base64'), chr(10), '') $$;
create function pg_temp.sig(n int) returns uuid language sql security definer as $$ select id from public.staff_signatures where staff_id = pg_temp.id('a', n) and retired_at is null $$;
create function pg_temp.review(k text) returns text language sql as $$ select pg_temp.try(format('select public.ahct_review_document_issuance(%L, %L, %L)', pg_temp.id('c', 1), k, 'Checked against the marks register')) $$;
update public.portal_rules set calendar_required = false, signatures_required = true;

insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2031.test' from generate_series(1, 8) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Ada Admin','u1@v2031.test','administrator','approved'), (pg_temp.id('a',2),'Cole Coordinator','u2@v2031.test','academic','approved'),
  (pg_temp.id('a',3),'Reg Registrar','u3@v2031.test','registrar','approved'), (pg_temp.id('a',4),'Fin Finance','u4@v2031.test','finance','approved'), (pg_temp.id('a',5),'Tom Tutor','u5@v2031.test','tutor','approved'), (pg_temp.id('a',8),'Pen Ding','u8@v2031.test','registrar','pending');
insert into public.courses(code, name, category, fee_ngn) values ('V2031A','Revit Beginner','V2031',1000), ('V2031B','CAD Beginner','V2031',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2031A' from public.lecturers where user_id = pg_temp.id('a',5);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2031',2038,1,now() - interval '3 days',now() + interval '20 days',true);
insert into public.applications(id, user_id, intake_id, status, pay_reference, total_ngn, form_data, passport_path, submitted_at) values (pg_temp.id('c',1), pg_temp.id('a',6), pg_temp.id('b',1), 'pending_payment', 'V2031-PAY', 2000, '{"surname":"Bello","firstName":"Aisha Musa","gender":"Female","dob":"2001-04-09"}', 'x/y.jpg', null);
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) values (pg_temp.id('c',1),'V2031A',1000,false), (pg_temp.id('c',1),'V2031B',1000,false);

-- ---------- the signature itself ----------
select pg_temp.be(4); set local role authenticated;
insert into r select 'a member of staff starts without a signature', public.my_signature()->>'required' = 'true' and public.my_signature()->'signature' = 'null' and public.my_signature()->>'name' = 'Fin Finance';
insert into r select 'only a real PNG picture is taken', pg_temp.try($q$select public.my_signature_save('data:image/svg+xml;base64,AAAA','drawn')$q$) like '22023%' and pg_temp.try(format('select public.my_signature_save(%L,%L)', 'data:image/png;base64,' || repeat('QUJD', 100), 'drawn')) like '22023%' and pg_temp.try(format('select public.my_signature_save(%L,%L)', pg_temp.pic(1), 'typed')) like '22023%';
insert into r select 'the signature table cannot be read or written directly', pg_temp.try('select * from public.staff_signatures') like '42501%' and pg_temp.try('delete from public.staff_signatures') like '42501%' and pg_temp.try('select public.signature_json(gen_random_uuid())') like '42501%';
insert into r select 'manual payment approval stops without a signature', pg_temp.try(format('select public.admin_review_payment(%L,%L,%L)', pg_temp.id('c',1), 'approved', 'Seen in bank')) like 'P0001 Add your signature before%';
insert into r select 'and nothing was saved', (pg_temp.app()).status = 'pending_payment';
insert into r select 'the signature is saved', pg_temp.try(format('select public.my_signature_save(%L,%L)', pg_temp.pic(4), 'drawn')) = 'ok';
insert into r select 'and shown back to its owner', public.my_signature()->'signature'->>'method' = 'drawn' and public.my_signature()->'signature'->>'image' = pg_temp.pic(4);
insert into r select 'the payment is then approved', pg_temp.try(format('select public.admin_review_payment(%L,%L,%L)', pg_temp.id('c',1), 'approved', 'Seen in bank')) = 'ok'; reset role;
insert into r select 'the manual receipt carries the finance signature', approval_signature = pg_temp.sig(4) from public.payments where application_id = pg_temp.id('c',1);
insert into public.payments(application_id, reference, expected_ngn, paid_ngn, provider, source, paid_at, verified_at) values (pg_temp.id('c',1), 'V2031-ONLINE', 5, 5, 'monnify', 'webhook', now(), now());
insert into r select 'an automatic payment needs no signature', approval_signature is null from public.payments where reference = 'V2031-ONLINE';
update public.applications set status = 'submitted', submitted_at = now() where id = pg_temp.id('c',1);

select pg_temp.be(3); set local role authenticated;
insert into r select 'an admission stops without a signature', pg_temp.try(format('select public.admin_set_admission(%L,%L)', pg_temp.id('c',1), 'approved')) like 'P0001 Add your signature%';
select public.my_signature_save(pg_temp.pic(3), 'uploaded');
insert into r select 'and is signed by the person who approved it', pg_temp.try(format('select public.admin_set_admission(%L,%L)', pg_temp.id('c',1), 'approved')) = 'ok' and (pg_temp.app()).admission_signature = pg_temp.sig(3); reset role;
update public.applications set admission_signature = null where id = pg_temp.id('c',1);
insert into r select 'the admission signature cannot be swapped later', (pg_temp.app()).admission_signature = pg_temp.sig(3);
select pg_temp.be(8); set local role authenticated;
insert into r select 'an account that is not approved cannot keep a signature', pg_temp.try(format('select public.my_signature_save(%L,%L)', pg_temp.pic(8), 'drawn')) like '42501%'; reset role;
select pg_temp.be(6); set local role authenticated;
insert into r select 'nor can a student', pg_temp.try('select public.my_signature()') like '42501%' and pg_temp.try(format('select public.my_signature_save(%L,%L)', pg_temp.pic(8), 'drawn')) like '42501%'; reset role;

-- ---------- results ----------
insert into public.exam_results(application_id, course_code, attendance, ca, exams, exam_obj, exam_prac, grading_model) values (pg_temp.id('c',1),'V2031A',36,25,27,0,0,'attendance_ca_exams_40_30_30'), (pg_temp.id('c',1),'V2031B',20,10,12,0,0,'attendance_ca_exams_40_30_30');
select pg_temp.be(2); set local role authenticated;
insert into r select 'results are not approved without the coordinator signature', pg_temp.try('select public.results_approve(array[(pg_temp.res(''V2031A'')).id])') like 'P0001 Add your signature%' and (pg_temp.res('V2031A')).approved_at is null;
select public.my_signature_save(pg_temp.pic(2), 'drawn');
insert into r select 'approving signs them', public.results_approve(array[(pg_temp.res('V2031A')).id, (pg_temp.res('V2031B')).id]) = 2 and (pg_temp.res('V2031A')).approved_signature = pg_temp.sig(2) and public.results_publish(array[(pg_temp.res('V2031A')).id, (pg_temp.res('V2031B')).id]) = 2;
insert into r select 'a failed course stops the certificate', public.ahct_academic_document_eligibility(pg_temp.id('c',1), 'certificate')->>'reason' like '%a pass in every course%'; reset role;
select pg_temp.be(6); set local role authenticated;
insert into r select 'the student result shows who signed, the photo, gender and date of birth', f->'signatory'->>'name' = 'Cole Coordinator' and f->'signatory'->>'image' = pg_temp.pic(2) and f->'student'->>'gender' = 'Female' and f->'student'->>'dob' = '2001-04-09' and f->'student'->>'passport_path' = 'x/y.jpg' and f->'institution'->>'letterhead_name' = 'AH Student Hub' from (select public.my_full_result() f) x; reset role;
update public.exam_results set published_at = null where application_id = pg_temp.id('c',1) and course_code = 'V2031B';
insert into r select 'taking a result back removes its signature', (pg_temp.res('V2031B')).approved_signature is null;
update public.exam_results set exams = 25 where application_id = pg_temp.id('c',1) and course_code = 'V2031B';
select pg_temp.be(2); set local role authenticated; select public.results_approve(array[(pg_temp.res('V2031B')).id]); select public.results_publish(array[(pg_temp.res('V2031B')).id]);
select public.my_signature_save(pg_temp.pic(9), 'drawn');
insert into r select 'a new signature does not change what is already signed', (pg_temp.res('V2031B')).approved_signature is distinct from pg_temp.sig(2) and (pg_temp.res('V2031B')).approved_signature is not null;

-- ---------- certificate ----------
insert into r select 'the coordinator reviews, and signs the certificate', pg_temp.review('certificate') = 'ok';
insert into r select 'only the registrar issues certificates', pg_temp.try(format('select public.admin_issue_certificates(array[%L::uuid])', pg_temp.id('c',1))) like '42501%'; reset role;
select pg_temp.be(3); set local role authenticated;
insert into r select 'not before the registrar approves', jsonb_array_length(public.admin_issue_certificates(array[pg_temp.id('c',1)])->'skipped') = 1;
insert into r select 'the registrar approves and issues it', pg_temp.review('certificate') = 'ok' and jsonb_array_length(public.admin_issue_certificates(array[pg_temp.id('c',1)])->'issued') = 1; reset role;
insert into r select 'both signatures are kept with the award', academic_signature = pg_temp.sig(2) and registrar_signature = pg_temp.sig(3) from public.document_issuance_reviews where application_id = pg_temp.id('c',1) and document_key = 'certificate';
insert into r select 'the certificate is on the student record', count(*) = 1 from public.student_documents where application_id = pg_temp.id('c',1) and document_key = 'certificate' and status = 'available';
select pg_temp.be(1); set local role authenticated;
insert into r select 'an administrator changes the certificate wording', public.certificate_settings_save(public.certificate_settings_get() || '{"signatory_title":"Head of Academy","show_partner":false}')->>'signatory_title' = 'Head of Academy';
insert into r select 'and it is kept', public.certificate_settings_get()->>'show_partner' = 'false';
insert into r select 'an unknown field or an empty line is refused', pg_temp.try($q$select public.certificate_settings_save(public.certificate_settings_get() || '{"body_text":"{{password}} has completed the course."}')$q$) like '22023 The wording uses%' and pg_temp.try($q$select public.certificate_settings_save(public.certificate_settings_get() || '{"intro":" "}')$q$) like '22023%';
insert into r select 'the administrator sees who can sign, never the picture', jsonb_array_length(public.signature_register()) >= 4 and position('base64' in public.signature_register()::text) = 0;
insert into r select 'a grade letter can be set, and is checked', pg_temp.try($q$select public.grading_save('{"attendance":40,"ca":30,"exams":30,"bands":[{"name":"Top","min":70,"pass":true,"letter":"a+"},{"name":"Fail","min":0,"pass":false}]}')$q$) = 'ok' and pg_temp.try($q$select public.grading_save('{"attendance":40,"ca":30,"exams":30,"bands":[{"name":"Top","min":70,"pass":true,"letter":"<b>"},{"name":"Fail","min":0,"pass":false}]}')$q$) like '22023 The letter for%';
reset role;
insert into r select 'letters follow the order of the grades', public.grading_letter(b, 'Distinction') = 'A' and public.grading_letter(b, 'Pass') = 'C' and public.grading_letter(b, 'Fail') = 'F' and public.grading_letter('[{"name":"Top","min":70,"pass":true,"letter":"A1"}]', 'Top') = 'A1' from (select bands b from public.grading_schemes where id = 1) x;
select pg_temp.be(2); set local role authenticated;
insert into r select 'other staff cannot change the certificate or the rules', pg_temp.try('select public.certificate_settings_get()') like '42501%' and pg_temp.try($q$select public.portal_rule_save('calendar_required', false, 'because I want to')$q$) like '42501%' and pg_temp.try('select public.signature_register()') like '42501%'; reset role;

-- ---------- the printed code ----------
select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', 'anon', true);
create temp table ref as select 'AHR-' || upper(left(replace(pg_temp.id('c',1)::text, '-', ''), 10)) as code, (select id from public.student_documents where application_id = pg_temp.id('c',1) and document_key = 'certificate') as cert; grant select on ref to anon;
set local role anon; select public.verify_document_code(code) from ref;
insert into r select 'a printed result is confirmed with its scores and a shortened name', v->>'valid' = 'true' and v->>'name' = 'Bello A. M.' and jsonb_array_length(v->'courses') = 2 and v->>'kind' = 'Student result' and v->>'overall' = 'Distinction' from (select public.verify_document_code(code) v from ref) x;
insert into r select 'nothing private is in the reply', v !~* 'u6@|2001-04-09|female|base64|y\.jpg' from (select public.verify_document_code(code)::text v from ref) x;
insert into r select 'a wrong or odd code is not confirmed', public.verify_document_code('AHR-FFFFFFFFFF') = '{"valid":false}' and public.verify_document_code('%') = '{"valid":false}' and public.verify_document_code(null) = '{"valid":false}';
insert into r select 'a document that was never produced is not confirmed', public.verify_document_code(cert::text) = '{"valid":false}' from ref; reset role;
update public.student_documents set metadata = metadata || '{"pdf_path":"x.pdf"}' where id = (select cert from ref);
set local role anon;
insert into r select 'a produced certificate is confirmed', v->>'valid' = 'true' and v->>'kind' = 'Certificate of Completion' and v->>'overall' is not null from (select public.verify_document_code(cert::text) v from ref) x; reset role;
update public.exam_results set published_at = null where application_id = pg_temp.id('c',1) and course_code = 'V2031A';
set local role anon; insert into r select 'a result taken back is no longer confirmed', public.verify_document_code(code) = '{"valid":false}' from ref; reset role;

-- ---------- the calendar ----------
select pg_temp.be(1); set local role authenticated;
insert into r select 'the administrator turns the calendar rule on; turning it off needs a reason', public.portal_rule_save('calendar_required', true, null)->>'calendar_required' = 'true' and pg_temp.try($q$select public.portal_rule_save('calendar_required', false, 'no')$q$) like '22023 Say why%'; reset role;
update public.academic_calendars set status = 'archived' where false;
select set_config('ahct.calendar_publish', 'on', true); update public.academic_calendars set status = 'archived' where status = 'published'; select set_config('ahct.calendar_publish', 'off', true);
create function pg_temp.lecture(at timestamptz) returns text language sql as $$ select pg_temp.try(format('insert into public.lectures(lecturer_id, course_code, title, held_at) select id, %L, %L, %L from public.lecturers where user_id = %L', 'V2031A', 'Walls', at, pg_temp.id('a',5))) $$;
create function pg_temp.work(at timestamptz) returns text language sql as $$ select pg_temp.try(format('insert into public.assignments(lecturer_id, course_code, title, due_at) select id, %L, %L, %L from public.lecturers where user_id = %L', 'V2031A', 'Plan', at, pg_temp.id('a',5))) $$;
create function pg_temp.intake(a timestamptz, b timestamptz) returns text language sql as $$ select pg_temp.try(format('insert into public.intakes(label, year, month, opens_at, closes_at, is_active) values (%L, 2039, 2, %L, %L, true)', 'V2031 next', a, b)) $$;
create function pg_temp.mark(n int) returns text language sql as $$ select pg_temp.try(format('update public.exam_results set exams = %s where application_id = %L and course_code = %L', n, pg_temp.id('c',1), 'V2031A')) $$;
insert into r select 'without a published calendar nothing academic goes ahead', bool_and(x like 'P0001 No academic calendar is published yet%') from unnest(array[pg_temp.lecture(now() + interval '1 day'), pg_temp.lecture(null), pg_temp.work(now() + interval '1 day'), pg_temp.work(null), pg_temp.intake(now(), now() + interval '9 days'), pg_temp.mark(20)]) x;
insert into r select 'an intake that is already open can still be closed', pg_temp.try(format('update public.intakes set closes_at = now(), is_active = false where id = %L', pg_temp.id('b',1))) = 'ok';
select pg_temp.be(2); set local role authenticated;
insert into r select 'results wait for the calendar too', pg_temp.try('select public.results_approve(array[(pg_temp.res(''V2031A'')).id])') like 'P0001 No academic calendar%';
insert into public.academic_calendars(id, title, session_label, starts_on, ends_on) values (pg_temp.id('d',1), 'V2031 year', '2026/2027', current_date - 60, current_date + 120);
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values (pg_temp.id('d',1),'admissions','Admissions', now() - interval '5 days', now() + interval '10 days'), (pg_temp.id('d',1),'teaching','Teaching', now() - interval '5 days', now() + interval '30 days'), (pg_temp.id('d',1),'exams','Exams', now() + interval '31 days', now() + interval '40 days');
select public.academic_calendar_set_status(pg_temp.id('d',1), 'published'); reset role;
insert into r select 'inside its period each thing is accepted', pg_temp.lecture(now() + interval '2 days') = 'ok' and pg_temp.work(now() + interval '20 days') = 'ok' and pg_temp.intake(now(), now() + interval '9 days') = 'ok' and pg_temp.mark(21) = 'ok';
insert into r select 'outside it each is refused, naming the period', pg_temp.lecture(now() + interval '35 days') like '%no teaching or test (CA) or orientation period on%this lecture%' and pg_temp.work(now() + interval '35 days') like '%this assignment cannot%' and pg_temp.intake(now(), now() + interval '19 days') like '%no admissions period%this intake%';
select pg_temp.be(2); set local role authenticated;
insert into r select 'results are approved in exam or results periods, published in the results period', pg_temp.try('select public.results_approve(array[(pg_temp.res(''V2031A'')).id])') like '%no exam or results period%approving results%';
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values (pg_temp.id('d',1),'exams','Early exams', now() - interval '1 day', now() + interval '1 day');
insert into r select 'approved, not yet published', public.results_approve(array[(pg_temp.res('V2031A')).id]) = 1 and pg_temp.try('select public.results_publish(array[(pg_temp.res(''V2031A'')).id])') like '%no results period%publishing results%';
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values (pg_temp.id('d',1),'results','Results', now() - interval '1 day', now() + interval '1 day');
insert into r select 'published in the results period', public.results_publish(array[(pg_temp.res('V2031A')).id]) = 1;
insert into r select 'nothing planned is outside the calendar', not exists (select 1 from jsonb_array_elements(public.academic_calendar_conflicts()) c where c->>'course' = 'V2031A');
delete from public.academic_calendar_periods where calendar_id = pg_temp.id('d',1) and kind = 'teaching';
insert into r select 'after the calendar changes, what no longer fits is listed', (select count(*) from jsonb_array_elements(public.academic_calendar_conflicts()) c where c->>'course' = 'V2031A') = 2;
insert into r select 'pages are told that the calendar is required', public.academic_calendar_published()->>'required' = 'true'; reset role;
select pg_temp.be(5); set local role authenticated; insert into r select 'a tutor cannot list the whole academy plan', pg_temp.try('select public.academic_calendar_conflicts()') like '42501%'; reset role;
insert into r select 'every step is in the activity log', (select count(distinct action) from public.audit_log where actor in (select pg_temp.id('a', n) from generate_series(1,5) n) and action in ('signature_saved','portal_rule_on','certificate_settings_saved','certificate_issued')) = 4;

-- ---------- clearing and moving marks (118) ----------
update public.applications set student_id = coalesce(student_id, 'V2031-001') where id = pg_temp.id('c',1);
update public.portal_rules set calendar_required = false;
update public.exam_results set published_at = null where application_id = pg_temp.id('c',1);
create function pg_temp.clear(c text, why text) returns text language sql as $$ select pg_temp.try(format('select public.results_clear(%L, %L, %L)', pg_temp.id('c',1), c, why)) $$;
create function pg_temp.move(a text, b text) returns text language sql as $$ select pg_temp.try(format('select public.results_move(%L, %L, %L, %L)', pg_temp.id('c',1), a, b, null)) $$;
select pg_temp.be(5); set local role authenticated;
insert into r select 'a tutor clears only their own course, with a reason', pg_temp.clear('V2031B', 'Wrong student') like '42501%' and pg_temp.clear('V2031A', 'no') like '22023 Say why%' and pg_temp.move('V2031A', 'V2031B') like '42501%'; reset role;
update public.exam_results set published_at = now(), approved_at = now() where application_id = pg_temp.id('c',1) and course_code = 'V2031A';
select pg_temp.be(1); set local role authenticated;
insert into r select 'a published result is reopened first', pg_temp.clear('V2031A', 'Wrong course') like '22023 This result is published%'; reset role;
update public.exam_results set published_at = null, approved_at = null where application_id = pg_temp.id('c',1) and course_code = 'V2031A';
select pg_temp.be(1); set local role authenticated;
insert into r select 'marks are not moved over other marks', pg_temp.move('V2031A', 'V2031B') like '22023 Marks can only be moved%' and public.results_move_targets(pg_temp.id('c',1), 'V2031A') = '[]';
insert into r select 'clearing goes back to no marks', pg_temp.clear('V2031B', 'Entered for the wrong student') = 'ok' and (pg_temp.res('V2031B')).id is null and pg_temp.clear('V2031B', 'Entered again') like 'P0002%';
insert into r select 'marks move to the right course', jsonb_array_length(public.results_move_targets(pg_temp.id('c',1), 'V2031A')) = 1 and pg_temp.move('V2031A', 'V2031B') = 'ok';
insert into r select 'the first course is empty and the other one waits for approval', (pg_temp.res('V2031A')).id is null and (pg_temp.res('V2031B')).attendance = 36 and (pg_temp.res('V2031B')).exams = 21 and (pg_temp.res('V2031B')).approved_at is null; reset role;
insert into r select 'the cleared marks stay in the activity log', count(*) = 2 and bool_or(note like 'attendance=36; ca=25; exams=21; reason: %moved to V2031B%') from public.audit_log where action = 'result_cleared' and target like pg_temp.id('c',1) || ':%';
select pg_temp.be(6); set local role authenticated; insert into r select 'a student cannot clear marks', pg_temp.clear('V2031B', 'I do not like it') like '42501%'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.31 checks failed: %', (select string_agg(name, '; ') from r where ok is distinct from true); end if; end $$;
rollback;
