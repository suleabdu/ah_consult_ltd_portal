-- V20.27: add a student or course with the payment stated, tidied marks, students-only exams, protected files and notes (112). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000027' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select case when n > 0 then pg_temp.id('a', n)::text else '' end u) x $$;
create function pg_temp.app(n int) returns public.applications language sql security definer as $$ select * from public.applications where user_id = pg_temp.id('a', n) order by created_at desc limit 1 $$;
create function pg_temp.bal(n int) returns text language sql security definer as $$ select due || '/' || paid || '/' || waived || '/' || owed from public.fee_balance((pg_temp.app(n)).id) $$;
create function pg_temp.add(actor int, who int, x jsonb) returns text language sql as $$ select pg_temp.try(format('select public.office_add_student(%L,%L,%L)', pg_temp.id('a', actor), pg_temp.id('a', who),
  jsonb_build_object('first_name','Ada','surname','Bello','email','u' || who || '@v2027.test','phone','08030000001','intake_id',pg_temp.id('b',1),'courses','["V2027A"]'::jsonb,'payment','{"state":"owes"}'::jsonb) || x)) $$;
create function pg_temp.settle(n int, amt int, p jsonb) returns text language sql as $$ select pg_temp.try(format('select public.admin_settle_fee(%L,%s,%L)', (pg_temp.app(n)).id, amt, p)) $$;
create function pg_temp.course(n int, c text, p jsonb) returns text language sql as $$ select pg_temp.try(format('select public.admin_add_course(%L,%L,%L)', (pg_temp.app(n)).id, c, p)) $$;

delete from public.payment_providers;
insert into auth.users(id, email, encrypted_password) select pg_temp.id('a', n), 'u' || n || '@v2027.test', null from generate_series(1, 20) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin','u1@v2027.test','administrator','approved'), (pg_temp.id('a',2),'Finance','u2@v2027.test','finance','approved'),
  (pg_temp.id('a',3),'Registrar','u3@v2027.test','registrar','approved'), (pg_temp.id('a',4),'Viewer','u4@v2027.test','viewer','approved'), (pg_temp.id('a',5),'Coordinator','u5@v2027.test','academic','approved');
insert into public.profiles(id, full_name, email) select id, 'Person', email from auth.users where email like '%@v2027.test' on conflict (id) do update set email = excluded.email;
insert into public.courses(code, name, category, fee_ngn, is_active, workflow_status) values ('V2027A','Revit','V2027',20000,true,'published'), ('V2027B','CAD','V2027',15000,true,'published'), ('V2027C','Hidden','V2027',5000,true,'draft');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2027',2037,1,now() - interval '9 days',now() + interval '30 days',true);

-- Add a student
select pg_temp.be(0); set local role service_role;
insert into r select 'only an administrator or registrar adds a student', pg_temp.add(2, 6, '{}') like '42501%' and pg_temp.add(4, 6, '{}') like '42501%' and pg_temp.add(5, 6, '{}') like '42501%';
insert into r select 'the payment must be stated; Paid needs a reference and Waived a reason', pg_temp.add(1, 6, '{"payment":{}}') like '22023 Choose Paid%' and pg_temp.add(1, 6, '{"payment":{"state":"paid"}}') like '22023 Enter the payment ref%' and pg_temp.add(1, 6, '{"payment":{"state":"waived"}}') like '22023 Say why%';
insert into r select 'names, start date and published courses are needed', pg_temp.add(1, 6, '{"surname":" "}') like '22023 Enter the first%' and pg_temp.add(1, 6, '{"intake_id":"x"}') like '22023 Choose a start%' and pg_temp.add(1, 6, '{"courses":[]}') like '22023 Choose at least%' and pg_temp.add(1, 6, '{"courses":["V2027C"]}') like '22023 Not a published%';
insert into r select 'a refused student leaves nothing behind', (pg_temp.app(6)).id is null;
insert into r select 'a registrar who may not record payments can still add someone who owes', pg_temp.add(3, 6, '{"payment":{"state":"paid","reference":"TRF-1"}}') like '42501%' and pg_temp.add(3, 6, '{"courses":["V2027A","V2027B"],"admit":true}') = 'ok';
insert into r select 'admitting at once issues the ID, and the fee is owed', (pg_temp.app(6)).student_id like 'AHCT%' and (pg_temp.app(6)).admission_decision = 'approved' and pg_temp.bal(6) = '35000/0/0/35000';
insert into r select 'the same person cannot be added twice', pg_temp.add(1, 6, '{}') like '23505%';
insert into r select 'without admitting, the application waits', pg_temp.add(1, 7, '{"payment":{"state":"paid","reference":" trf 77 "}}') = 'ok' and (pg_temp.app(7)).status = 'submitted' and (pg_temp.app(7)).student_id is null and pg_temp.bal(7) = '20000/20000/0/0';
insert into r select 'a payment reference works once', pg_temp.add(1, 8, '{"payment":{"state":"paid","reference":"TRF77"}}') like '23505%';
insert into r select 'a waived fee is settled without money', pg_temp.add(1, 8, '{"first_name":"Chidi","surname":"Eze","admit":true,"payment":{"state":"waived","reason":"Scholarship"}}') = 'ok' and pg_temp.bal(8) = '20000/0/20000/0';
insert into r select 'someone under 16 is refused', pg_temp.add(1, 9, jsonb_build_object('dob', (current_date - 3000)::text)) not like 'ok%';
reset role; select pg_temp.be(1); set local role authenticated;
insert into r select 'the page cannot add students directly', pg_temp.add(1, 9, '{}') like '42501%';
-- Fees owed
select pg_temp.be(2);
insert into r select 'Finance sees who owes', (select count(*) = 1 and max(x->>'owed') = '35000' and max(x->>'courses') = 'Revit, CAD' from jsonb_array_elements(public.fees_owed()) x where x->>'email' like '%@v2027.test');
insert into r select 'an amount above the debt, or no reference, is refused', pg_temp.settle(6, 40000, '{"state":"paid","reference":"TRF-90"}') like '22023 Enter an amount%' and pg_temp.settle(6, 1000, '{"state":"paid"}') like '22023 Enter the payment ref%' and pg_temp.settle(6, 1000, '{"state":"owes"}') like '22023%';
insert into r select 'part payments add up', pg_temp.settle(6, 10000, '{"state":"paid","reference":"TRF-90"}') = 'ok' and pg_temp.bal(6) = '35000/10000/0/25000';
insert into r select 'and the rest can be waived', pg_temp.settle(6, 25000, '{"state":"waived","reason":"Staff discount"}') = 'ok' and pg_temp.bal(6) = '35000/10000/25000/0' and pg_temp.settle(6, 1, '{"state":"waived","reason":"Staff discount"}') like '22023 This student owes nothing%';
select pg_temp.be(4); insert into r select 'a viewer records nothing', pg_temp.settle(6, 1, '{"state":"waived","reason":"Staff discount"}') like '42501%';
select pg_temp.be(6); insert into r select 'students see neither the list nor the reasons', pg_temp.try('select public.fees_owed()') like '42501%' and (select count(*) = 0 from public.fee_waivers);
reset role; update public.payments set is_test = true where reference = 'OFFICE-TRF-90'; insert into r select 'test money does not settle a fee', pg_temp.bal(6) = '35000/0/25000/10000';
-- Add a course
select pg_temp.be(5); set local role authenticated;
insert into r select 'the fee is shown before anything is saved', public.admin_add_course((pg_temp.app(8)).id, 'V2027B', null, false)->>'fee' = '15000' and pg_temp.bal(8) = '20000/0/20000/0';
insert into r select 'the coordinator adds a course; its fee is owed', pg_temp.course(8, 'V2027B', '{"state":"paid","reference":"TRF-5"}') like '42501%' and pg_temp.course(8, 'V2027B', '{"state":"owes"}') = 'ok' and pg_temp.bal(8) = '35000/0/20000/15000';
insert into r select 'not twice, not hidden courses, not before admission', pg_temp.course(8, 'V2027B', '{"state":"owes"}') like '23505%' and pg_temp.course(8, 'V2027C', '{"state":"owes"}') like '22023 Choose a pub%' and pg_temp.course(7, 'V2027B', '{"state":"owes"}') like '22023 Approve the%';
select pg_temp.be(2); insert into r select 'Finance does not enrol students', pg_temp.course(8, 'V2027A', '{"state":"owes"}') like '42501%';

-- Tidied marks
reset role;
create function pg_temp.m(t text, top numeric default 30, whole boolean default true) returns text language sql as $$ select coalesce(j->>'error', j->>'mark', 'none') || coalesce(' | ' || (j->>'note'), '') from (select public.mark_tidy(t, top, whole) j) x $$;
insert into r select 'plain whole numbers are left alone', pg_temp.m('17') = '17' and pg_temp.m(' 17 ') = '17' and pg_temp.m('17.0') = '17' and pg_temp.m('') = 'none' and pg_temp.m(null) = 'none';
insert into r select 'halves round up, below a half rounds down', pg_temp.m('17.5') = '18 | 17.5 → 18' and pg_temp.m('17.4') = '17 | 17.4 → 17' and pg_temp.m('17,5') = '18 | 17,5 → 18';
insert into r select 'marks out of the maximum, words after the number and hidden spaces are tidied', pg_temp.m('17/30') = '17 | 17/30 → 17' and pg_temp.m('17 out of 30') like '17 |%' and pg_temp.m('17 marks') like '17 |%' and pg_temp.m(chr(160) || '17' || chr(8203)) = '17' and pg_temp.m('''17') like '17 |%';
insert into r select 'absent, a dash and N/A mean no mark', pg_temp.m('Absent') = 'none | "Absent" → no mark' and pg_temp.m('-') like 'none |%' and pg_temp.m('N/A') like 'none |%';
insert into r select 'real problems are never guessed', pg_temp.m('17/20') like '%not out of 30' and pg_temp.m('31') = '31 is above 30' and pg_temp.m('30.4') = '30.4 is above 30' and pg_temp.m('-5') like '%below 0' and pg_temp.m('56%') like '%percentage' and pg_temp.m('2026-05-10') like '%date' and pg_temp.m('5/10/2026') like '%date' and pg_temp.m('seventeen') like '%not a number' and pg_temp.m('l7') like '%not a number' and pg_temp.m('1 7') like '%not a number';
insert into r select 'exam marks keep two decimals', pg_temp.m('17.5', 60, false) = '17.5' and pg_temp.m('17.255', 60, false) = '17.26 | 17.255 → 17.26' and pg_temp.m('17/60', 60, false) = '17 | 17/60 → 17';
create function pg_temp.row(n int, sid text, a text, b text, c text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('row', n, 'student_id', sid, 'course_code', ' v2027a ', 'attendance', a, 'ca', b, 'exams', c)) $$;
select pg_temp.be(5); set local role authenticated;
insert into s select 'up', public.results_import(pg_temp.row(2, ' ' || lower((pg_temp.app(6)).student_id) || chr(160), '35.5', '25/30', '-') || pg_temp.row(3, (pg_temp.app(8)).student_id, 'abc', '20', '20'), true);
insert into r select 'the upload says what it changed and saves the good row', v->'rows'->0->>'state' = 'new' and v->'rows'->0->'tidied' = '["Attendance 35.5 → 36","CA 25/30 → 25","Exams \"-\" → no mark"]' and v->'rows'->0->'marks' = '[36, 25, null]' from s where k = 'up';
insert into r select 'and stops only the critical row', v->'rows'->1->>'message' = 'Attendance must be a whole number from 0 to 40: "abc" is not a number.' and v->'counts'->>'error' = '1' from s where k = 'up';
reset role; insert into r select 'the activity log keeps the original marks', exists (select 1 from public.audit_log where action = 'result_saved' and note like '%tidied: Attendance 35.5 → 36, CA 25/30 → 25%');

-- Exam candidates
insert into public.applications(id, user_id, intake_id, status, admission_decision, student_id, passport_path, admin_archived_at) select pg_temp.id('c', n), pg_temp.id('a', n), pg_temp.id('b',1), case when n = 13 then 'rejected' else 'approved' end, case when n = 13 then 'rejected' else 'approved' end, 'V2027-' || n, 'p', case when n = 12 then now() end from generate_series(10, 16) n;
insert into public.application_courses(application_id, course_code, fee_ngn, deferred) select pg_temp.id('c', n), case when n = 11 then 'V2027B' else 'V2027A' end, 0, n = 14 from generate_series(10, 16) n;
insert into public.portal_exams(id, title, course_code, intake_id, duration_minutes, opens_at, closes_at, created_by) values (pg_temp.id('e',1), 'V2027 exam', 'V2027A', pg_temp.id('b',1), 30, now() - interval '1 hour', now() + interval '2 hours', pg_temp.id('a',5));
insert into public.portal_exam_questions(exam_id, kind, prompt, marks) values (pg_temp.id('e',1), 'essay', 'Explain.', 10);
create function pg_temp.cand(n int) returns text language sql as $$ select pg_temp.try(format('insert into public.portal_exam_candidates(id, exam_id, full_name, email, candidate_ref) values (%L,%L,%L,%L,%L)', pg_temp.id('d', n), pg_temp.id('e',1), 'Cand ' || n, 'u' || n || '@v2027.test', 'V2027-' || n)) $$;
create function pg_temp.go(n int) returns text language sql as $$ select pg_temp.try(format('select public.portal_exam_start(%L,%L,%L,%L,null,null,null,%L)', 'u' || n || '@v2027.test', 'V2027-' || n, pg_temp.id('e',1), lpad(n::text, 64, '0'), 'pc')) $$;
select pg_temp.be(5); set local role authenticated;
insert into r select 'an admitted student of the course is added', pg_temp.cand(10) = 'ok' and pg_temp.cand(15) = 'ok' and pg_temp.cand(16) = 'ok';
insert into r select 'every other person is refused with the reason', pg_temp.cand(11) like '%not on this course.' and pg_temp.cand(12) like '%record is archived.' and pg_temp.cand(13) like '%not registered as a student.' and pg_temp.cand(14) like '%has deferred this course.' and pg_temp.cand(20) like '%not registered as a student.';
insert into r select 'the check before adding gives the reason too', public.portal_exam_candidate_precheck(pg_temp.id('e',1), 'u11@v2027.test', 'V2027-11')->>'problem' = 'not_on_course';
insert into r select 'the finder shows who cannot be added', (select x->>'problem' from jsonb_array_elements(public.portal_exam_candidate_search(pg_temp.id('e',1), 'u11@v2027', 'all', 5)->'rows') x) = 'not on this course';
reset role; update public.applications set admin_archived_at = now() where id = pg_temp.id('c', 15); set local role authenticated;
insert into r select 'publishing names the people who cannot sit', pg_temp.try(format('select public.portal_exam_set_status(%L,%L)', pg_temp.id('e',1), 'published')) like '22023 These candidates cannot sit this exam: Cand 15 (student record is archived).%' and pg_temp.try(format('select public.portal_exam_open(%L,%L,null)', pg_temp.id('e',1), now() + interval '2 hours')) like '22023 These candidates%';
reset role; update public.applications set admin_archived_at = null where id = pg_temp.id('c', 15); set local role authenticated;
insert into r select 'once corrected it publishes', pg_temp.try(format('select public.portal_exam_set_status(%L,%L)', pg_temp.id('e',1), 'published')) = 'ok';
reset role; select pg_temp.be(0);
insert into r select 'an eligible student starts', pg_temp.go(10) = 'ok';
update public.application_courses set deferred = true where application_id = pg_temp.id('c', 16); update public.applications set admin_archived_at = now() where id = pg_temp.id('c', 10);
insert into r select 'someone who has since left the course cannot start', pg_temp.go(16) like '%EXAM_NOT_ELIGIBLE%' and pg_temp.try(format('select public.portal_exam_hall_ready(%L,%L,%L,null,null)', 'u16@v2027.test', 'V2027-16', pg_temp.id('e',1))) like '%EXAM_NOT_ELIGIBLE%';
insert into r select 'and is told why at sign-in', public.portal_exam_candidate_exams('u16@v2027.test', 'V2027-16')->'exams'->0->>'not_eligible' = 'has deferred this course';
insert into r select 'an exam in progress is not interrupted', pg_temp.go(10) = 'ok' and public.portal_exam_candidate_exams('u10@v2027.test', 'V2027-10')->'exams'->0->>'not_eligible' is null;
-- Exam sign-in
create function pg_temp.cred(n int, t text) returns text language sql as $$ select coalesce(public.portal_exam_credential('U' || n || '@v2027.test', t)::text, 'no') $$;
set local search_path = public, extensions, pg_temp;
update auth.users set encrypted_password = crypt('V2027-10', gen_salt('bf', 4)), last_sign_in_at = now() where id = pg_temp.id('a', 10);
update auth.users set encrypted_password = crypt('My own pass', gen_salt('bf', 4)), last_sign_in_at = now() where id = pg_temp.id('a', 15);
update auth.users set encrypted_password = crypt('random lock', gen_salt('bf', 4)), last_sign_in_at = null where id = pg_temp.id('a', 16);
insert into r select 'the student ID works while it is the password', pg_temp.cred(10, 'v2027-10') = '{"ref": "V2027-10"}' and pg_temp.cred(16, 'V2027-16') = '{"ref": "V2027-16"}';
insert into r select 'a student with their own password must use it', pg_temp.cred(15, 'V2027-15') = '{"needs": "password"}' and pg_temp.cred(15, 'My own pass') = '{"ref": "V2027-15"}' and pg_temp.cred(15, 'my own pass') = 'no';
insert into r select 'wrong details and strangers get nothing', pg_temp.cred(10, 'V2027-11') = 'no' and pg_temp.cred(19, 'V2027-19') = 'no' and pg_temp.cred(10, '') = 'no';
insert into r select 'only the server can ask', not has_function_privilege('authenticated', 'public.portal_exam_credential(text,text)', 'execute') and not has_function_privilege('anon', 'public.portal_exam_problem(uuid,text)', 'execute');

-- Assignments
insert into public.lecturers(id, full_name, email, is_active) values (pg_temp.id('f',9), 'Tutor', 't@v2027.test', true);
insert into public.assignments(id, lecturer_id, course_code, title, due_at, allow_late) values (pg_temp.id('f',1), pg_temp.id('f',9), 'V2027A', 'In time', now() + interval '1 day', false), (pg_temp.id('f',2), pg_temp.id('f',9), 'V2027A', 'Past', now() - interval '1 hour', false), (pg_temp.id('f',3), pg_temp.id('f',9), 'V2027A', 'Past, late allowed', now() - interval '1 hour', true);
create function pg_temp.hand(n int) returns text language sql as $$ select pg_temp.try(format('select public.submit_assignment(%L,%L,%L,%L)', pg_temp.id('f', n), pg_temp.id('c',15), 'My work', pg_temp.id('a',15) || '/' || pg_temp.id('f', n) || '/work.pdf')) $$;
create function pg_temp.file(n int, u int default 15, nm text default 'x.pdf') returns boolean language sql as $$ select public.can_write_submission_file(pg_temp.id('a', u) || '/' || pg_temp.id('f', n) || '/' || nm) $$;
select pg_temp.be(15); set local role authenticated;
insert into r select 'files are accepted only while work is accepted', pg_temp.file(1) and not pg_temp.file(2) and pg_temp.file(3) and not pg_temp.file(1, 16) and not public.can_write_submission_file(pg_temp.id('a',15) || '/anything.pdf');
insert into r select 'late work is refused unless the tutor allows it', pg_temp.hand(1) = 'ok' and pg_temp.hand(2) like '%due date has passed%' and pg_temp.hand(3) = 'ok';
reset role;
insert into r select 'and is marked Late', (select is_late from public.submissions where assignment_id = pg_temp.id('f',3)) and not (select is_late from public.submissions where assignment_id = pg_temp.id('f',1));
set local role authenticated; insert into r select 'a file that was handed in cannot be replaced', not pg_temp.file(1, 15, 'work.pdf') and pg_temp.file(1, 15, 'second.pdf');
reset role; update public.submissions set graded_at = now() where assignment_id = pg_temp.id('f',1); set local role authenticated; insert into r select 'nothing can be added after marking', not pg_temp.file(1, 15, 'second.pdf');

-- Photos
create function pg_temp.pic(n int, nm text default 'new.jpg') returns text language sql as $$ select pg_temp.id('a',n) || '/' || pg_temp.id('c',n) || '/' || nm $$;
reset role; insert into storage.objects(bucket_id, name) values ('passports', pg_temp.pic(15)); set local role authenticated;
insert into r select 'an admitted student cannot change the photo', not public.can_write_passport(pg_temp.pic(15)) and pg_temp.try(format('select public.student_photo_saved(%L,%L)', pg_temp.id('c',15), pg_temp.pic(15))) like '42501%' and pg_temp.try(format('select public.admin_allow_photo(%L)', pg_temp.id('c',15))) like '42501%';
select pg_temp.be(3); insert into r select 'the office can allow a new one', pg_temp.try(format('select public.admin_allow_photo(%L)', pg_temp.id('c',15))) = 'ok';
select pg_temp.be(15); insert into r select 'used once, then fixed again', public.can_write_passport(pg_temp.pic(15)) and not public.can_write_passport(pg_temp.pic(16)) and pg_temp.try(format('select public.student_photo_saved(%L,%L)', pg_temp.id('c',15), pg_temp.pic(15, 'missing.jpg'))) like '22023%'
  and pg_temp.try(format('select public.student_photo_saved(%L,%L)', pg_temp.id('c',15), pg_temp.pic(15))) = 'ok';
insert into r select 'the new photo is fixed', not public.can_write_passport(pg_temp.pic(15)) and (pg_temp.app(15)).passport_path = pg_temp.pic(15);
reset role; update public.applications set passport_path = null where id = pg_temp.id('c',16); select pg_temp.be(16); set local role authenticated; insert into r select 'someone without a photo may add the first one', public.can_write_passport(pg_temp.pic(16));

-- Office notes and settings
select pg_temp.be(1); select public.admin_archive_application(pg_temp.id('c',16), 'Left without notice');
insert into r select 'staff see why a record was archived', (select reason = 'Left without notice' and archived_by = pg_temp.id('a',1) from public.application_archive_notes where application_id = pg_temp.id('c',16)) and (pg_temp.app(16)).admin_archive_reason is null;
select pg_temp.be(16); insert into r select 'the student does not', (select count(*) = 0 from public.application_archive_notes);
select pg_temp.be(1); select public.admin_restore_application(pg_temp.id('c',16)); insert into r select 'restoring clears the note', (select count(*) = 0 from public.application_archive_notes where application_id = pg_temp.id('c',16));
reset role; insert into public.site_settings(key, value) values ('v2027_private', '{}'), ('location', '{}') on conflict (key) do nothing; set local role anon; select pg_temp.be(0);
insert into r select 'visitors read only the website settings', (select count(*) = 0 from public.site_settings where key = 'v2027_private') and (select count(*) = 1 from public.site_settings where key = 'location');
reset role; select pg_temp.be(16); set local role authenticated; insert into r select 'and so do students', (select count(*) = 0 from public.site_settings where key = 'v2027_private') and (select count(*) = 1 from public.site_settings where key = 'location');

-- The student list: handed out and recorded in one step
create function pg_temp.list(who int, a text) returns text language plpgsql as $$ begin perform pg_temp.be(who); return pg_temp.try('select public.admin_student_list(' || a || ')'); end $$;
reset role; set local role authenticated;
insert into r select 'finance, a viewer and a student cannot download the list', pg_temp.list(2, '''registered'',null,null,false,''Class list''') like '42501%' and pg_temp.list(4, '''registered'',null,null,false,''Class list''') like '42501%' and pg_temp.list(16, '''registered'',null,null,false,''Class list''') like '42501%';
insert into r select 'a reason and a known list are needed', pg_temp.list(3, '''registered'',null,null,false,'' x ''') like '22023 Say why%' and pg_temp.list(3, '''other'',null,null,false,''Class list''') like '22023%' and pg_temp.list(3, 'null,null,null,false,''Class list''') like '22023%' and pg_temp.list(3, '''registered'',null,''NOPE'',false,''Class list''') like '22023%';
reset role; insert into r select 'a refused download leaves no entry', not exists (select 1 from public.audit_log where action = 'student_list_downloaded' and actor in (select id from auth.users where email like '%@v2027.test')); set local role authenticated;
select pg_temp.be(5); insert into s select 'list', public.admin_student_list('registered', pg_temp.id('b',1), 'V2027A', false, 'Class  list'); select pg_temp.be(3); insert into s select 'full', public.admin_student_list('all', pg_temp.id('b',1), null, true, 'Calling applicants');
select pg_temp.be(1); insert into s select 'admin', public.admin_student_list('registered', pg_temp.id('b',1), null, true, 'Monthly report'); insert into s select 'log', public.student_list_downloads(3);
insert into r select 'the coordinator gets admitted students of the course, without contact details', jsonb_array_length(v->'rows') > 0 and not exists (select 1 from jsonb_array_elements(v->'rows') x where x ? 'email' or x ? 'phone' or x->>'decision' <> 'approved' or x->>'courses' not like '%Revit%') from s where k = 'list';
insert into r select 'all applications include those still waiting, with contacts when asked', exists (select 1 from jsonb_array_elements(v->'rows') x where x->>'decision' is distinct from 'approved') and not exists (select 1 from jsonb_array_elements(v->'rows') x where not x ? 'email') from s where k = 'full';
insert into r select 'the log says who, how many, what and why', v->0->>'actor_name' = 'Admin' and v->1->>'actor_name' = 'Registrar' and v->2->>'actor_name' = 'Coordinator' and v->2->>'target' ~ '^\d+ registered students?$' and v->2->>'note' like 'Role: Academic coordinator · Start date: V2027 · Course: Revit · Email and phone: left out · Reason: Class list' and v->1->>'note' like '%included%' from s where k = 'log';
insert into r select 'the file carries its record number', (select v->>'record' from s where k = 'admin') = (select v->0->>'id' from s where k = 'log');
insert into r select 'an empty list is not downloaded', pg_temp.list(3, format('''registered'',%L,''V2027C'',false,''Class list''', pg_temp.id('b',1))) like 'P0002%';
insert into r select 'others cannot read who downloaded', pg_temp.list(2, 'null,null,null,null,null') like '42501%' and (select pg_temp.try('select public.student_list_downloads()')) like '42501%';
reset role; insert into r select 'the entry cannot be changed or removed', pg_temp.try('delete from public.audit_log where action = ''student_list_downloaded''') not like 'ok%' and pg_temp.try('update public.audit_log set note = ''x'' where action = ''student_list_downloaded''') not like 'ok%';

reset role;
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.27 regression failures'; end if; end $$;
rollback;
