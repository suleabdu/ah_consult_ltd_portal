-- V19.2: course-based exam access for tutors, exam analytics, the public exam schedule,
-- lecture planning and the academic calendar (migrations 079 and 080).
-- Runs after every migration (scripts/test-sql.sh), inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000000f1','ct1@example.test'),
  ('00000000-0000-0000-0000-0000000000f2','ct2@example.test'),
  ('00000000-0000-0000-0000-0000000000f3','acad@example.test'),
  ('00000000-0000-0000-0000-0000000000f4','root@example.test');
insert into public.staff(id, full_name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000f1','Course Tutor','ct1@example.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000000f2','Other Tutor','ct2@example.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000000f3','Academic Lead','acad@example.test','academic','approved'),
  ('00000000-0000-0000-0000-0000000000f4','Super Admin','root@example.test','administrator','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V192-CAD','AutoCAD Essentials','Design software',1000), ('V192-REV','Revit Basics','BIM',1000);
-- Approved tutors get a lecturer record automatically; link it to the tutor and a course.
insert into public.lecturers(full_name, email, user_id, is_active) values
  ('Course Tutor','ct1@example.test','00000000-0000-0000-0000-0000000000f1',true),
  ('Other Tutor','ct2@example.test','00000000-0000-0000-0000-0000000000f2',true)
  on conflict (email) do update set user_id = excluded.user_id, is_active = true;
create temp table lect as select email, id from public.lecturers where email in ('ct1@example.test','ct2@example.test');
grant select on lect to authenticated, anon;
insert into public.lecturer_courses select id, 'V192-CAD' from lect where email = 'ct1@example.test';
insert into public.lecturer_courses select id, 'V192-REV' from lect where email = 'ct2@example.test';

insert into public.intakes(label, year, month) select 'Exam Test Intake', extract(year from now())::int, extract(month from now())::int;
create temp table r(name text, ok boolean);
grant all on r to authenticated, anon, service_role;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- the super admin sets an exam for a course ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true);
with e as (insert into public.portal_exams(title, course_code, duration_minutes) values ('CAD Final', 'V192-CAD', 45) returning id) insert into ids select 'exam', id from e;
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), 'Bola Ade', 'bola@example.test', 'AHS-9');

-- ---------- the course tutor sees and manages it; another tutor does not ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',true);
insert into r select 'course tutor sees the admin-created exam', count(*) = 1 from public.portal_exams where id = (select v from ids where k='exam');
insert into r select 'course tutor can manage it', public.portal_exam_can_manage((select v from ids where k='exam'));
insert into r select 'course tutor sees its candidates', count(*) = 1 from public.portal_exam_candidates where exam_id = (select v from ids where k='exam');
update public.portal_exams set instructions = 'Bring your own mouse.' where id = (select v from ids where k='exam');
insert into r select 'course tutor can update it', instructions = 'Bring your own mouse.' from public.portal_exams where id = (select v from ids where k='exam');
delete from public.portal_exams where id = (select v from ids where k='exam');
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into r select 'course tutor cannot delete an exam set by the admin', count(*) = 1 from public.portal_exams where id = (select v from ids where k='exam');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',true);
insert into r select 'analytics include the course exam', exists (select 1 from jsonb_array_elements(public.portal_exam_analytics()->'exams') x where x->>'id' = (select v::text from ids where k='exam') and (x->>'candidates')::int = 1 and x->>'phase' = 'draft' and x->>'mine' = 'false');
insert into r select 'course roster is available to the course tutor', jsonb_typeof(public.portal_exam_course_roster('V192-CAD')) = 'array';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f2',true);
insert into r select 'other tutors do not see it', count(*) = 0 from public.portal_exams where id = (select v from ids where k='exam');
insert into r select 'other tutors get no analytics row', not exists (select 1 from jsonb_array_elements(public.portal_exam_analytics()->'exams') x where x->>'id' = (select v::text from ids where k='exam'));
do $$ begin
  begin perform public.portal_exam_course_roster('V192-CAD'); insert into r values ('roster is refused for other courses', false);
  exception when others then insert into r values ('roster is refused for other courses', true); end;
end $$;

-- ---------- lecture planned by the admin records the planner ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true);
with l as (insert into public.lectures(lecturer_id, course_code, title, held_at) values ((select id from lect where email = 'ct1@example.test'),'V192-CAD','Layers and blocks', now() + interval '2 days') returning id) insert into ids select 'lecture', id from l;
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into r select 'lecture records who planned it', planned_by_name = 'Super Admin' from public.lectures where id = (select v from ids where k='lecture');

-- ---------- public exam schedule ----------
insert into r values ('schedule is service-role only', not has_function_privilege('anon','public.portal_exam_public_schedule()','execute'));
insert into r select 'draft exams are not on the public schedule', not (public.portal_exam_public_schedule()::text like '%CAD Final%');

-- ---------- academic calendar ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f2',true);
do $$ begin
  begin insert into public.academic_calendars(title, session_label, starts_on, ends_on) values ('Tutor calendar','2027/28','2027-01-01','2027-12-31'); insert into r values ('tutors cannot create calendars', false);
  exception when others then insert into r values ('tutors cannot create calendars', true); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f3',true);
with c as (insert into public.academic_calendars(title, session_label, starts_on, ends_on, enforce, status)
  values ('Academic calendar', '2026/27', (now() - interval '30 days')::date, (now() + interval '300 days')::date, true, 'published') returning id, status)
insert into ids select 'cal', id from c;
insert into r select 'new calendars start as draft', status = 'draft' from public.academic_calendars where id = (select v from ids where k='cal');
do $$ begin
  begin perform public.academic_calendar_set_status((select v from ids where k='cal'), 'published'); insert into r values ('cannot publish an empty calendar', false);
  exception when others then insert into r values ('cannot publish an empty calendar', sqlerrm like '%period%'); end;
end $$;
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values
  ((select v from ids where k='cal'), 'teaching', 'First semester teaching', now() - interval '10 days', now() + interval '40 days'),
  ((select v from ids where k='cal'), 'exams', 'First semester exams', now() + interval '41 days', now() + interval '55 days');
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at, is_public) values
  ((select v from ids where k='cal'), 'event', 'Staff moderation meeting', now() + interval '56 days', now() + interval '57 days', false);
do $$ begin
  begin update public.academic_calendars set status = 'published' where id = (select v from ids where k='cal'); insert into r values ('status changes only through publish', false);
  exception when others then insert into r values ('status changes only through publish', true); end;
end $$;
select public.academic_calendar_set_status((select v from ids where k='cal'), 'published');
insert into r select 'academic coordinator publishes the calendar', status = 'published' and published_by_name = 'Academic Lead' from public.academic_calendars where id = (select v from ids where k='cal');
insert into r select 'staff see staff-only periods', jsonb_array_length(public.academic_calendar_published()->'periods') = 3;

-- enforcement: lectures inside teaching; exams inside exam or CA periods
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true);
insert into public.lectures(lecturer_id, course_code, title, held_at) values ((select id from lect where email = 'ct1@example.test'),'V192-CAD','Inside teaching', now() + interval '5 days');
insert into r values ('lecture inside a teaching period is accepted', true);
do $$ begin
  begin insert into public.lectures(lecturer_id, course_code, title, held_at) values ((select id from lect where email = 'ct1@example.test'),'V192-CAD','During exams', now() + interval '45 days'); insert into r values ('lecture outside teaching is refused when enforced', false);
  exception when others then insert into r values ('lecture outside teaching is refused when enforced', sqlerrm like '%teaching period%'); end;
end $$;
insert into public.portal_exam_questions(exam_id, position, kind, prompt, options, correct, marks)
  values ((select v from ids where k='exam'), 1, 'single', 'Which command draws a line?', '["LINE","CIRCLE"]', '[0]', 2);
update public.portal_exams set opens_at = now() + interval '42 days', closes_at = now() + interval '43 days' where id = (select v from ids where k='exam');
select public.portal_exam_set_status((select v from ids where k='exam'), 'published');
insert into r select 'exam inside an exam period can be published', status = 'published' from public.portal_exams where id = (select v from ids where k='exam');
select public.portal_exam_set_status((select v from ids where k='exam'), 'draft');
do $$ begin
  begin
    update public.portal_exams set opens_at = now() + interval '3 days', closes_at = now() + interval '4 days' where id = (select v from ids where k='exam');
    perform public.portal_exam_set_status((select v from ids where k='exam'), 'published');
    insert into r values ('exam outside an exam period cannot be published', false);
  exception when others then insert into r values ('exam outside an exam period cannot be published', sqlerrm like '%exam or continuous assessment%'); end;
end $$;

reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into r values ('signed-out visitors can read the published calendar', has_function_privilege('anon','public.academic_calendar_published()','execute'));
insert into r values ('signed-out visitors cannot publish', not has_function_privilege('anon','public.academic_calendar_set_status(uuid,text)','execute'));
select set_config('request.jwt.claim.sub','',true);
set local role anon;
insert into r select 'visitors see public periods only', jsonb_array_length(public.academic_calendar_published()->'periods') = 2;
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null

-- ---------- exam candidates are matched to student records (migration 081) ----------
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000c1','stu@example.test'), ('00000000-0000-0000-0000-0000000000c2','other@example.test'), ('00000000-0000-0000-0000-0000000000c3','appl@example.test');
insert into public.profiles(id, full_name, email) values ('00000000-0000-0000-0000-0000000000c1','Enrolled Student','stu@example.test'),
  ('00000000-0000-0000-0000-0000000000c2','Other Course Student','other@example.test'), ('00000000-0000-0000-0000-0000000000c3','Applicant','appl@example.test')
  on conflict (id) do update set email = excluded.email, full_name = excluded.full_name;
insert into public.intakes(label, year, month) values ('V192 Intake', 2026, 12);
insert into public.applications(id, user_id, intake_id, total_ngn, status, admission_decision, student_id)
  select '20000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', id, 1000, 'paid', 'approved', 'AHS-V192-1' from public.intakes where label = 'V192 Intake';
insert into public.applications(id, user_id, intake_id, total_ngn, status, admission_decision, student_id)
  select '20000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c2', id, 1000, 'paid', 'approved', 'AHS-V192-2' from public.intakes where label = 'V192 Intake';
insert into public.applications(id, user_id, intake_id, total_ngn, status)
  select '20000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c3', id, 1000, 'pending_payment' from public.intakes where label = 'V192 Intake';
insert into public.application_courses(application_id, course_code, fee_ngn) values ('20000000-0000-0000-0000-0000000000c1','V192-CAD',1000), ('20000000-0000-0000-0000-0000000000c2','V192-REV',1000), ('20000000-0000-0000-0000-0000000000c3','V192-CAD',1000);
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values
  ((select v from ids where k='exam'), 'Enrolled Student', 'STU@example.test', 'AHS-V192-1'),
  ((select v from ids where k='exam'), 'Other Course Student', 'other@example.test', 'AHS-V192-2'),
  ((select v from ids where k='exam'), 'Applicant', 'appl@example.test', 'X-3');
insert into r select 'an enrolled student is recognised as enrolled on the course', enrolment = 'enrolled' and student_id = 'AHS-V192-1' and user_id = '00000000-0000-0000-0000-0000000000c1' from public.portal_exam_candidates where email = 'stu@example.test';
insert into r select 'a student on another course is recognised', enrolment = 'other_course' and student_id = 'AHS-V192-2' from public.portal_exam_candidates where email = 'other@example.test';
insert into r select 'a candidate without an account is external', enrolment = 'external' and user_id is null from public.portal_exam_candidates where email = 'bola@example.test';
insert into r select 'an applicant who is not admitted is not counted as a student', enrolment = 'applicant' from public.portal_exam_candidates where email = 'appl@example.test';
update public.applications set admission_decision = 'approved', student_id = 'AHS-V192-3' where id = '20000000-0000-0000-0000-0000000000c3';
insert into r select 'admission later links the candidate as an enrolled student', enrolment = 'enrolled' and student_id = 'AHS-V192-3' from public.portal_exam_candidates where email = 'appl@example.test';
insert into public.application_courses(application_id, course_code, fee_ngn) values ('20000000-0000-0000-0000-0000000000c2','V192-CAD',1000);
insert into r select 'enrolling on the course updates the link', enrolment = 'enrolled' from public.portal_exam_candidates where email = 'other@example.test';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',true);
insert into r select 'analytics split enrolled and not-enrolled candidates', exists (select 1 from jsonb_array_elements(public.portal_exam_analytics()->'exams') x where x->>'id' = (select v::text from ids where k='exam') and (x->>'enrolled_candidates')::int = 3 and (x->>'not_enrolled_candidates')::int = 1);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',true);
insert into r select 'the student sees their Exam Portal exams once published', jsonb_array_length(public.student_portal_exams()) = (select count(*) from public.portal_exams where id = (select v from ids where k='exam') and status in ('published','closed'));
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',true);
insert into r select 'students never see questions or answers in their exam list', not (public.student_portal_exams()::text like '%correct%');
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into r values ('signed-out visitors cannot list student exams', not has_function_privilege('anon','public.student_portal_exams()','execute'));

-- ---------- intake and email + student ID checks (migration 081) ----------
insert into r select 'new exams take the current intake', intake_id is not null from public.portal_exams where id = (select v from ids where k='exam');
do $$ begin insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), 'Impostor', 'someone@example.test', 'AHS-V192-1');
  insert into r values ('a student ID registered to another email is refused', false);
exception when others then insert into r values ('a student ID registered to another email is refused', sqlerrm like '%different email%'); end $$;
do $$ begin insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), 'Enrolled Student', 'stu@example.test', 'WRONG-1');
  insert into r values ('a student''s email with a different ID is refused', false);
exception when others then insert into r values ('a student''s email with a different ID is refused', sqlerrm like '%belongs to student AHS-V192-1%'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true);
set local role authenticated;
insert into r select 'precheck: unknown email and ID will create a student', public.portal_exam_candidate_precheck((select v from ids where k='exam'), 'newbie@example.test', 'AHS-NEW-1')->>'action' = 'create';
insert into r select 'precheck: an existing student is linked', public.portal_exam_candidate_precheck((select v from ids where k='exam'), 'stu@example.test', 'AHS-V192-1')->>'action' = 'link';
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000c9','newbie@example.test');
insert into public.profiles(id, email) values ('00000000-0000-0000-0000-0000000000c9','newbie@example.test') on conflict (id) do update set email = excluded.email;
set local role service_role;
select public.portal_exam_register_student('00000000-0000-0000-0000-0000000000f4', (select v from ids where k='exam'), '00000000-0000-0000-0000-0000000000c9', 'New Student', 'newbie@example.test', 'AHS-NEW-1');
reset role; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true) \g /dev/null
insert into r select 'the new student record has the ID, intake and course', exists (select 1 from public.applications ap join public.application_courses ac on ac.application_id = ap.id
  where ap.user_id = '00000000-0000-0000-0000-0000000000c9' and ap.student_id = 'AHS-NEW-1' and ap.admission_decision = 'pending' and ac.course_code = 'V192-CAD'
  and ap.intake_id = (select intake_id from public.portal_exams where id = (select v from ids where k='exam')));
insert into r select 'the new student ID is reserved', exists (select 1 from public.student_id_reservations where student_id = 'AHS-NEW-1');
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), 'New Student', 'newbie@example.test', 'AHS-NEW-1');
insert into r select 'the new candidate is a registered student', enrolment = 'registered' and student_id = 'AHS-NEW-1' from public.portal_exam_candidates where email = 'newbie@example.test';
insert into r values ('staff cannot call student registration directly', not has_function_privilege('authenticated','public.portal_exam_register_student(uuid,uuid,uuid,text,text,text)','execute'));
with e as (insert into public.portal_exams(title, duration_minutes) values ('No intake exam', 30) returning id) insert into ids select 'exam2', id from e;
update public.portal_exams set intake_id = null, opens_at = now() + interval '42 days', closes_at = now() + interval '43 days' where id = (select v from ids where k='exam2');
insert into public.portal_exam_questions(exam_id, kind, prompt, marks, options, correct) select (select v from ids where k='exam2'), kind, prompt, marks, options, correct from public.portal_exam_questions where exam_id = (select v from ids where k='exam') limit 1;
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam2'), 'Bola Ade', 'bola@example.test', 'AHS-9');
do $$ begin perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f4',true); perform public.portal_exam_set_status((select v from ids where k='exam2'), 'published');
  insert into r values ('an exam without an intake cannot be published', false);
exception when others then insert into r values ('an exam without an intake cannot be published', sqlerrm like '%intake%'); end $$;

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'V19.2 regression failures'; end if; end $$;
rollback;
