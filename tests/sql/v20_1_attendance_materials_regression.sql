-- V20.1: attendance register and course materials library (migration 092).
-- Runs after every migration (scripts/test-sql.sh), inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
grant all on r to authenticated, anon, service_role;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- people: two tutors, an academic lead, a registrar, three students, an applicant ----------
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000020a1','t1@v201.test'), ('00000000-0000-0000-0000-0000000020a2','t2@v201.test'),
  ('00000000-0000-0000-0000-0000000020a3','acad@v201.test'), ('00000000-0000-0000-0000-0000000020a4','reg@v201.test'),
  ('00000000-0000-0000-0000-0000000020b1','s1@v201.test'), ('00000000-0000-0000-0000-0000000020b2','s2@v201.test'),
  ('00000000-0000-0000-0000-0000000020b3','s3@v201.test'), ('00000000-0000-0000-0000-0000000020b4','ap@v201.test');
insert into public.staff(id, full_name, email, role, status) values
  ('00000000-0000-0000-0000-0000000020a1','Tutor One','t1@v201.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000020a2','Tutor Two','t2@v201.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000020a3','Academic Lead','acad@v201.test','academic','approved'),
  ('00000000-0000-0000-0000-0000000020a4','Registrar','reg@v201.test','registrar','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V201-CAD','AutoCAD','Beginner',1000), ('V201-REV','Revit','Beginner',1000);
insert into public.lecturers(full_name, email, user_id, is_active) values
  ('Tutor One','t1@v201.test','00000000-0000-0000-0000-0000000020a1',true), ('Tutor Two','t2@v201.test','00000000-0000-0000-0000-0000000020a2',true)
  on conflict (email) do update set user_id = excluded.user_id, is_active = true;
insert into public.lecturer_courses select id, 'V201-CAD' from public.lecturers where email = 't1@v201.test';
insert into public.lecturer_courses select id, 'V201-REV' from public.lecturers where email = 't2@v201.test';
insert into public.profiles(id, full_name, email) values
  ('00000000-0000-0000-0000-0000000020b1','Ada Student','s1@v201.test'), ('00000000-0000-0000-0000-0000000020b2','Bola Student','s2@v201.test'),
  ('00000000-0000-0000-0000-0000000020b3','Revit Student','s3@v201.test'), ('00000000-0000-0000-0000-0000000020b4','Applicant','ap@v201.test')
  on conflict (id) do update set email = excluded.email, full_name = excluded.full_name;
insert into public.intakes(label, year, month) values ('V201 Intake', 2026, 12), ('V201 Other Intake', 2027, 1);
insert into public.applications(id, user_id, intake_id, total_ngn, status, admission_decision, student_id)
  select '20100000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000020b1', id, 1000, 'paid', 'approved', 'AHS-V201-1' from public.intakes where label = 'V201 Intake';
insert into public.applications(id, user_id, intake_id, total_ngn, status, admission_decision, student_id)
  select '20100000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000020b2', id, 1000, 'paid', 'approved', 'AHS-V201-2' from public.intakes where label = 'V201 Intake';
insert into public.applications(id, user_id, intake_id, total_ngn, status, admission_decision, student_id)
  select '20100000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000020b3', id, 1000, 'paid', 'approved', 'AHS-V201-3' from public.intakes where label = 'V201 Intake';
insert into public.applications(id, user_id, intake_id, total_ngn, status)
  select '20100000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000020b4', id, 1000, 'pending_payment' from public.intakes where label = 'V201 Intake';
insert into public.application_courses(application_id, course_code, fee_ngn) values
  ('20100000-0000-0000-0000-0000000000b1','V201-CAD',1000), ('20100000-0000-0000-0000-0000000000b2','V201-CAD',1000),
  ('20100000-0000-0000-0000-0000000000b3','V201-REV',1000), ('20100000-0000-0000-0000-0000000000b4','V201-CAD',1000);
with l as (insert into public.lectures(lecturer_id, course_code, intake_id, title, held_at)
  select le.id, 'V201-CAD', i.id, 'Drawing basics', now() - interval '2 days' from public.lecturers le, public.intakes i where le.email = 't1@v201.test' and i.label = 'V201 Intake' returning id)
  insert into ids select 'past', id from l;
with l as (insert into public.lectures(lecturer_id, course_code, intake_id, title, held_at)
  select le.id, 'V201-CAD', i.id, 'Layers', now() + interval '5 days' from public.lecturers le, public.intakes i where le.email = 't1@v201.test' and i.label = 'V201 Intake' returning id)
  insert into ids select 'future', id from l;
insert into storage.buckets(id, name) values ('materials','materials') on conflict (id) do nothing;
insert into storage.objects(bucket_id, name) values
  ('materials', '00000000-0000-0000-0000-0000000020a1/notes.pdf'), ('materials', '00000000-0000-0000-0000-0000000020a1/other-intake.pdf'),
  ('materials', '00000000-0000-0000-0000-0000000020a2/notes.pdf');

set local role authenticated;

-- ---------- the course tutor opens and marks the register ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020a1',true) \g /dev/null
insert into r select 'register lists only admitted students of the course', jsonb_array_length(public.lecture_register((select v from ids where k='past'))->'students') = 2;
insert into r select 'register allows marking a past lecture', (public.lecture_register((select v from ids where k='past'))->'lecture'->>'can_mark')::boolean;
insert into r select 'tutor saves two marks', public.save_lecture_attendance((select v from ids where k='past'),
  '[{"application_id":"20100000-0000-0000-0000-0000000000b1","status":"present"},{"application_id":"20100000-0000-0000-0000-0000000000b2","status":"late","note":"Traffic"}]'::jsonb) = 2;
insert into r select 'a changed mark replaces the earlier one', public.save_lecture_attendance((select v from ids where k='past'),
  '[{"application_id":"20100000-0000-0000-0000-0000000000b2","status":"absent"}]'::jsonb) = 1;
do $$ begin perform public.save_lecture_attendance((select v from ids where k='future'), '[{"application_id":"20100000-0000-0000-0000-0000000000b1","status":"present"}]'::jsonb);
  insert into r values ('a future lecture cannot be marked', false);
exception when others then insert into r values ('a future lecture cannot be marked', sqlerrm like '%on or after the lecture date%'); end $$;
do $$ begin perform public.save_lecture_attendance((select v from ids where k='past'), '[{"application_id":"20100000-0000-0000-0000-0000000000b3","status":"present"}]'::jsonb);
  insert into r values ('a student of another course cannot be marked', false);
exception when others then insert into r values ('a student of another course cannot be marked', sqlerrm like '%not enrolled%'); end $$;
do $$ begin perform public.save_lecture_attendance((select v from ids where k='past'), '[{"application_id":"20100000-0000-0000-0000-0000000000b4","status":"present"}]'::jsonb);
  insert into r values ('an applicant who is not admitted cannot be marked', false);
exception when others then insert into r values ('an applicant who is not admitted cannot be marked', sqlerrm like '%not enrolled%'); end $$;
do $$ begin perform public.save_lecture_attendance((select v from ids where k='past'), '[{"application_id":"20100000-0000-0000-0000-0000000000b1","status":"asleep"}]'::jsonb);
  insert into r values ('unknown marks are refused', false);
exception when others then insert into r values ('unknown marks are refused', sqlerrm like '%Unknown attendance mark%'); end $$;

-- ---------- the tutor publishes a material from their own folder ----------
insert into ids select 'mat', public.add_course_material('V201-CAD', null, 'Course notes', 'Week 1', '00000000-0000-0000-0000-0000000020a1/notes.pdf', 'notes.pdf', 1200, 'application/pdf');
insert into ids select 'mat2', public.add_course_material('V201-CAD', (select id from public.intakes where label = 'V201 Other Intake'), 'Other intake notes', null, '00000000-0000-0000-0000-0000000020a1/other-intake.pdf', 'other.pdf', 1200, 'application/pdf');
do $$ begin perform public.add_course_material('V201-CAD', null, 'Stolen', null, '00000000-0000-0000-0000-0000000020a2/notes.pdf', 'n.pdf', 1, 'application/pdf');
  insert into r values ('a file from someone else''s folder cannot be published', false);
exception when others then insert into r values ('a file from someone else''s folder cannot be published', sqlerrm like '%own materials folder%'); end $$;
do $$ begin perform public.add_course_material('V201-CAD', null, 'Missing', null, '00000000-0000-0000-0000-0000000020a1/missing.pdf', 'm.pdf', 1, 'application/pdf');
  insert into r values ('a material needs an uploaded file', false);
exception when others then insert into r values ('a material needs an uploaded file', sqlerrm like '%not found%'); end $$;

-- ---------- another tutor cannot touch this course ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020a2',true) \g /dev/null
do $$ begin perform public.lecture_register((select v from ids where k='past'));
  insert into r values ('another course''s tutor cannot open the register', false);
exception when others then insert into r values ('another course''s tutor cannot open the register', sqlerrm like '%Only the course tutor%'); end $$;
do $$ begin perform public.add_course_material('V201-CAD', null, 'Intruder', null, '00000000-0000-0000-0000-0000000020a2/notes.pdf', 'n.pdf', 1, 'application/pdf');
  insert into r values ('another course''s tutor cannot publish materials', false);
exception when others then insert into r values ('another course''s tutor cannot publish materials', sqlerrm like '%Only the course tutor%'); end $$;
do $$ begin perform public.remove_course_material((select v from ids where k='mat'));
  insert into r values ('another tutor cannot remove the material', false);
exception when others then insert into r values ('another tutor cannot remove the material', sqlerrm like '%Only the person%'); end $$;
insert into r select 'another tutor cannot read the material file', not public.can_read_course_material('00000000-0000-0000-0000-0000000020a1/notes.pdf');
insert into r select 'another tutor sees no materials of the course', not exists (select 1 from public.course_materials where course_code = 'V201-CAD');

-- ---------- students ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020b1',true) \g /dev/null
insert into r select 'student sees 100% for their course', (select (x->>'percent')::int from jsonb_array_elements(public.my_learning()->'attendance') x where x->>'course_code' = 'V201-CAD') = 100;
insert into r select 'student sees materials for their course and intake only', jsonb_array_length(public.my_learning()->'materials') = 1;
insert into r select 'student can open their course material', public.can_read_course_material('00000000-0000-0000-0000-0000000020a1/notes.pdf');
insert into r select 'student cannot open another intake''s material', not public.can_read_course_material('00000000-0000-0000-0000-0000000020a1/other-intake.pdf');
insert into r select 'students cannot read the attendance table directly', not exists (select 1 from public.lecture_attendance);
do $$ begin perform public.save_lecture_attendance((select v from ids where k='past'), '[{"application_id":"20100000-0000-0000-0000-0000000000b1","status":"present"}]'::jsonb);
  insert into r values ('students cannot mark attendance', false);
exception when others then insert into r values ('students cannot mark attendance', sqlerrm like '%Only the course tutor%'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020b2',true) \g /dev/null
insert into r select 'late then absent counts as 0%', (select (x->>'percent')::int from jsonb_array_elements(public.my_learning()->'attendance') x where x->>'course_code' = 'V201-CAD') = 0;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020b3',true) \g /dev/null
insert into r select 'a student of another course sees none of these materials', jsonb_array_length(public.my_learning()->'materials') = 0;
insert into r select 'a student of another course cannot open the file', not public.can_read_course_material('00000000-0000-0000-0000-0000000020a1/notes.pdf');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020b4',true) \g /dev/null
insert into r select 'an applicant who is not admitted cannot open the file', not public.can_read_course_material('00000000-0000-0000-0000-0000000020a1/notes.pdf');

-- ---------- staff report ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020a4',true) \g /dev/null
insert into r select 'registrar report lists both students with one held lecture',
  (select jsonb_array_length(rep->'students') = 2 and (rep->>'lectures')::int = 1 from (select public.attendance_report('V201-CAD') rep) z);
insert into r select 'report counts present, late and absent',
  (select sum((x->>'present')::int) = 1 and sum((x->>'absent')::int) = 1 from jsonb_array_elements(public.attendance_report('V201-CAD')->'students') x);
insert into r select 'registrar can read attendance rows', (select count(*) from public.lecture_attendance) = 2;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020b1',true) \g /dev/null
do $$ begin perform public.attendance_report('V201-CAD');
  insert into r values ('students cannot open the course report', false);
exception when others then insert into r values ('students cannot open the course report', sqlerrm like '%do not have access%'); end $$;

-- ---------- removing a material ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020a1',true) \g /dev/null
insert into r select 'the publisher removes the material and gets the file path back', public.remove_course_material((select v from ids where k='mat')) = '00000000-0000-0000-0000-0000000020a1/notes.pdf';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000020a3',true) \g /dev/null
insert into r select 'academic staff can remove any material', public.remove_course_material((select v from ids where k='mat2')) is not null;

-- ---------- grants ----------
reset role;
insert into r select 'marking and materials are recorded in the audit log', exists (select 1 from public.audit_log where action = 'attendance_marked' and target = (select v from ids where k='past')::text);
insert into r select 'materials are recorded in the audit log', (select count(*) from public.audit_log where action in ('course_material_added','course_material_removed')) = 4;
insert into r select 'visitors cannot call the register', not has_function_privilege('anon', 'public.lecture_register(uuid)', 'execute');
insert into r select 'visitors cannot call my_learning', not has_function_privilege('anon', 'public.my_learning()', 'execute');
insert into r select 'lecture_student_ids is internal', not has_function_privilege('authenticated', 'public.lecture_student_ids(uuid)', 'execute');
insert into r select 'no direct writes to attendance', not has_table_privilege('authenticated', 'public.lecture_attendance', 'insert');

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'V20.1 regression failures'; end if; end $$;
rollback;
