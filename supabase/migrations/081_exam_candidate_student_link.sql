-- 081_exam_candidate_student_link.sql
-- Exam candidates are matched to student records. When a candidate's email belongs to a
-- Student Hub account, the candidate is linked to that account and to the student's admitted
-- application, and classified:
--   enrolled      admitted student enrolled (not deferred) on the exam's course
--   other_course  admitted student, but not on the exam's course
--   applicant     has a Student Hub account or application that is not yet admitted
--   external      no Student Hub account with that email
-- Linked students see their Exam Portal exams in the student portal, enrolled candidates count
-- as the course's students everywhere they already appear, and dashboards report enrolled and
-- not-enrolled candidates separately.
--
-- Every exam belongs to an intake (required before publishing), so candidates, results and
-- analytics are reported per intake.
--
-- Candidates are checked on BOTH email and student ID: a student ID registered to another
-- email, or an admitted student's email used with a different ID, is refused. When neither
-- matches any record, the exam-portal function (action add_candidates) creates the student:
-- a Student Hub account (no password, no email sent; the student sets a password with
-- "Forgot password") and a student record with that ID in the exam's intake and course.
-- That record is enrolment "registered": a student with an ID whose admission and payment
-- are still pending. Admission letters are issued only when admissions approves it.

alter table public.portal_exam_candidates
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists application_id uuid references public.applications(id) on delete set null,
  add column if not exists student_id text,
  add column if not exists enrolment text not null default 'external'
    check (enrolment in ('enrolled','registered','other_course','applicant','external'));
create index if not exists portal_exam_candidates_user_idx on public.portal_exam_candidates(user_id);
create index if not exists portal_exam_candidates_enrolment_idx on public.portal_exam_candidates(exam_id, enrolment);

-- Started candidates stay locked: their identity (exam, name, email, ID) cannot change and
-- they cannot be removed. Updating only the student link is allowed.
create or replace function public.portal_exam_candidates_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (new.exam_id is distinct from old.exam_id or lower(trim(new.email)) is distinct from old.email
       or trim(regexp_replace(new.full_name, '\s+', ' ', 'g')) is distinct from old.full_name or trim(new.candidate_ref) is distinct from old.candidate_ref)) then
    if exists (select 1 from public.portal_exam_attempts a where a.candidate_id = old.id) then
      raise exception 'This candidate has already started the exam and cannot be changed or removed.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := lower(trim(new.email)); new.full_name := trim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
  new.candidate_ref := trim(new.candidate_ref);
  return new;
end $$;


-- ---------- every exam belongs to an intake ----------
alter table public.portal_exams add column if not exists intake_id uuid references public.intakes(id) on delete set null;
create index if not exists portal_exams_intake_idx on public.portal_exams(intake_id);

-- The current intake: the latest active intake that has started, otherwise the next one.
create or replace function public.portal_current_intake()
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select id from (
    (select id, 0 as pri, -(year * 12 + month) as k from public.intakes
      where coalesce(is_active, true) and year * 12 + month <= extract(year from now())::int * 12 + extract(month from now())::int
      order by year desc, month desc limit 1)
    union all
    (select id, 1, year * 12 + month from public.intakes
      where coalesce(is_active, true) and year * 12 + month > extract(year from now())::int * 12 + extract(month from now())::int
      order by year, month limit 1)
  ) x order by pri, k limit 1
$$;
revoke all on function public.portal_current_intake() from public, anon;
grant execute on function public.portal_current_intake() to authenticated;

-- Existing exams: the intake that was running when the exam was created.
update public.portal_exams e set intake_id = coalesce(
    (select i.id from public.intakes i where i.year * 12 + i.month <= extract(year from e.created_at)::int * 12 + extract(month from e.created_at)::int order by i.year desc, i.month desc limit 1),
    (select i.id from public.intakes i order by i.year, i.month limit 1))
 where intake_id is null;

create or replace function public.portal_exam_require_intake()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then new.intake_id := coalesce(new.intake_id, public.portal_current_intake()); return new; end if;
  if new.status = 'published' and old.status is distinct from 'published' and new.intake_id is null then
    raise exception 'Choose the intake this exam belongs to before publishing it.';
  end if;
  return new;
end $$;
revoke all on function public.portal_exam_require_intake() from public, anon, authenticated;
drop trigger if exists portal_exams_require_intake on public.portal_exams;
create trigger portal_exams_require_intake before insert or update on public.portal_exams
  for each row execute function public.portal_exam_require_intake();

-- ---------- identity check: email AND student ID ----------
-- Returns {action:'link'|'create', enrolment, student_id, name} or raises a clear message.
create or replace function public.portal_exam_identity(p_exam uuid, p_email text, p_ref text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_ref text := trim(coalesce(p_ref, ''));
  v_user uuid; v_id record; v_sid text; v_name text; v_course text; v_intake uuid;
begin
  select course_code, intake_id into v_course, v_intake from public.portal_exams where id = p_exam;
  select id, full_name into v_user, v_name from public.profiles where lower(email) = v_email limit 1;
  select ap.id, ap.user_id, ap.student_id into v_id from public.applications ap
   where ap.student_id is not null and lower(ap.student_id) = lower(v_ref) limit 1;
  if v_id.id is not null and (v_user is null or v_id.user_id <> v_user) then
    raise exception 'Student ID % is registered to a different email address. Check the email and the ID.', v_ref;
  end if;
  if v_id.id is null and exists (select 1 from public.student_id_reservations r where lower(r.student_id) = lower(v_ref)) then
    raise exception 'Student ID % was issued before and cannot be reused.', v_ref;
  end if;
  if v_user is not null and v_id.id is null then
    select ap.student_id into v_sid from public.applications ap
     where ap.user_id = v_user and ap.student_id is not null and ap.status not in ('rejected','expired')
     order by (ap.admission_decision = 'approved') desc, ap.created_at desc limit 1;
    if v_sid is not null then
      raise exception 'This email belongs to student %. Use that student ID as the candidate ID.', v_sid;
    end if;
  end if;
  if v_user is not null then
    return jsonb_build_object('action', 'link', 'student_id', v_id.student_id, 'name', v_name);
  end if;
  return jsonb_build_object('action', 'create', 'student_id', v_ref, 'name', null, 'has_course_and_intake', v_intake is not null and v_course is not null);
end $$;
revoke all on function public.portal_exam_identity(uuid, text, text) from public, anon, authenticated;

-- What happens if staff add this candidate (called by staff who manage the exam).
create or replace function public.portal_exam_candidate_precheck(p_exam uuid, p_email text, p_ref text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot add candidates to this exam.'; end if;
  r := public.portal_exam_identity(p_exam, p_email, p_ref);
  if r->>'action' = 'create' then
    if exists (select 1 from public.staff where lower(email) = lower(trim(p_email))) then
      raise exception 'That email belongs to a staff account and cannot be registered as a student.';
    end if;
    if trim(coalesce(p_ref, '')) !~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{2,63}$' then
      raise exception 'Enter the student ID (3 to 64 letters, numbers, / _ . or -) so a student record can be created.';
    end if;
    if not (r->>'has_course_and_intake')::boolean then
      raise exception 'Choose this exam''s course and intake before registering new students.';
    end if;
  end if;
  return r;
end $$;
revoke all on function public.portal_exam_candidate_precheck(uuid, text, text) from public, anon;
grant execute on function public.portal_exam_candidate_precheck(uuid, text, text) to authenticated;

-- Create the student record for a new candidate. Called only by the exam-portal function
-- (service role) after it has created the account for p_user; p_actor is the signed-in staff.
create or replace function public.portal_exam_register_student(p_actor uuid, p_exam uuid, p_user uuid, p_name text, p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; v_email text := lower(trim(p_email)); v_ref text := trim(p_ref);
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); v_first text; v_last text; v_fee int; a_id uuid; who text;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot add candidates to this exam.'; end if;
  select * into e from public.portal_exams where id = p_exam;
  if e.intake_id is null or e.course_code is null then raise exception 'Choose this exam''s course and intake before registering new students.'; end if;
  if length(v_name) < 2 then raise exception 'Enter the student''s full name.'; end if;
  if not exists (select 1 from auth.users where id = p_user and lower(email) = v_email) then raise exception 'The new account does not match this email.'; end if;
  if exists (select 1 from public.staff where id = p_user) then raise exception 'Staff accounts cannot be registered as students.'; end if;
  if exists (select 1 from public.applications where user_id = p_user and student_id is not null) then raise exception 'This person already has a student ID.'; end if;
  if v_ref !~ '^[A-Za-z0-9][A-Za-z0-9/_.-]{2,63}$' then raise exception 'Enter a valid student ID.'; end if;
  if exists (select 1 from public.applications where lower(student_id) = lower(v_ref))
     or exists (select 1 from public.student_id_reservations where lower(student_id) = lower(v_ref)) then
    raise exception 'Student ID % is already in use.', v_ref;
  end if;
  v_first := split_part(v_name, ' ', 1); v_last := nullif(trim(substr(v_name, length(v_first) + 1)), '');
  select fee_ngn into v_fee from public.courses where code = e.course_code;
  select full_name into who from public.staff where id = p_actor;
  update public.profiles set full_name = coalesce(nullif(full_name, ''), v_name), email = v_email where id = p_user;
  insert into public.applications(user_id, intake_id, status, total_ngn, student_id, form_data, idempotency_key)
  values (p_user, e.intake_id, 'pending_payment', coalesce(v_fee, 0), v_ref,
    jsonb_build_object('firstName', v_first, 'surname', coalesce(v_last, v_first), 'email', v_email,
      'source', 'exam_portal_registration', 'registeredForExam', e.id, 'registeredBy', coalesce(who, 'Staff')),
    'EXAM-REG-' || e.id::text || '-' || p_user::text)
  returning id into a_id;
  insert into public.application_courses(application_id, course_code, fee_ngn) values (a_id, e.course_code, coalesce(v_fee, 0));
  insert into public.student_id_reservations(student_id, intake_id, application_id) values (v_ref, e.intake_id, a_id);
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (p_actor, coalesce(who, 'Staff'), 'exam_candidate.student_registered', a_id::text,
    'Student ' || v_ref || ' created for exam ' || e.id::text || '; admission and payment pending');
  return jsonb_build_object('application_id', a_id, 'student_id', v_ref);
end $$;
revoke all on function public.portal_exam_register_student(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_register_student(uuid, uuid, uuid, text, text, text) to service_role;

create or replace function public.portal_exam_candidate_link()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_course text; v_intake uuid; v_user uuid; v_app record;
begin
  -- New candidates, or a changed email or ID, must pass the email + student ID check.
  if tg_op = 'INSERT' or lower(trim(new.email)) is distinct from old.email or trim(new.candidate_ref) is distinct from old.candidate_ref then
    perform public.portal_exam_identity(new.exam_id, new.email, new.candidate_ref);
  end if;
  select course_code, intake_id into v_course, v_intake from public.portal_exams where id = new.exam_id;
  select id into v_user from public.profiles where lower(email) = lower(trim(new.email)) limit 1;
  new.user_id := v_user; new.application_id := null; new.student_id := null;
  if v_user is null then new.enrolment := 'external'; return new; end if;
  select ap.id, ap.student_id, ap.admission_decision = 'approved' as admitted,
         exists (select 1 from public.application_courses ac where ac.application_id = ap.id and ac.course_code = v_course and not ac.deferred) as on_course
    into v_app
    from public.applications ap
   where ap.user_id = v_user and (ap.admission_decision = 'approved' or (ap.student_id is not null and ap.status not in ('rejected','expired')))
   order by (ap.admission_decision = 'approved') desc,
            (exists (select 1 from public.application_courses ac where ac.application_id = ap.id and ac.course_code = v_course and not ac.deferred)) desc,
            (ap.intake_id = v_intake) desc, ap.created_at desc
   limit 1;
  if v_app.id is null then new.enrolment := 'applicant'; return new; end if;
  new.application_id := v_app.id; new.student_id := v_app.student_id;
  new.enrolment := case when not v_app.admitted then 'registered' when v_app.on_course then 'enrolled' else 'other_course' end;
  return new;
end $$;
revoke all on function public.portal_exam_candidate_link() from public, anon, authenticated;
drop trigger if exists portal_exam_candidate_link on public.portal_exam_candidates;
create trigger portal_exam_candidate_link before insert or update of email, exam_id on public.portal_exam_candidates
  for each row execute function public.portal_exam_candidate_link();

-- Re-link when admission or enrolment changes, or when an exam's course changes.
create or replace function public.portal_exam_relink_user(p_user uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.portal_exam_candidates c set email = c.email
   where c.email in (select lower(email) from public.profiles where id = p_user and email is not null);
$$;
revoke all on function public.portal_exam_relink_user(uuid) from public, anon, authenticated;

create or replace function public.portal_exam_relink_from_application()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid;
begin
  if tg_table_name = 'applications' then v_user := coalesce(new.user_id, old.user_id);
  else select user_id into v_user from public.applications where id = coalesce(new.application_id, old.application_id); end if;
  if v_user is not null then perform public.portal_exam_relink_user(v_user); end if;
  return null;
end $$;
revoke all on function public.portal_exam_relink_from_application() from public, anon, authenticated;
drop trigger if exists portal_exam_relink_admission on public.applications;
create trigger portal_exam_relink_admission after update of admission_decision, student_id, status on public.applications
  for each row execute function public.portal_exam_relink_from_application();
drop trigger if exists portal_exam_relink_enrolment on public.application_courses;
create trigger portal_exam_relink_enrolment after insert or update or delete on public.application_courses
  for each row execute function public.portal_exam_relink_from_application();

create or replace function public.portal_exam_relink_exam()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.course_code is distinct from old.course_code or new.intake_id is distinct from old.intake_id then
    update public.portal_exam_candidates set email = email where exam_id = new.id;
  end if;
  return null;
end $$;
revoke all on function public.portal_exam_relink_exam() from public, anon, authenticated;
drop trigger if exists portal_exam_relink_exam on public.portal_exams;
create trigger portal_exam_relink_exam after update of course_code, intake_id on public.portal_exams
  for each row execute function public.portal_exam_relink_exam();

-- Link the candidates already registered.
update public.portal_exam_candidates set email = email;

-- ---------- analytics with enrolment breakdown ----------
create or replace function public.portal_exam_analytics()
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with ex as (
    select e.id, e.title, e.course_code, c.name as course_name, c.category, e.status, e.created_by,
           e.created_by_name, e.pass_mark, e.results_published_at, e.proctoring_enabled, e.created_at,
           e.opens_at, e.closes_at, e.duration_minutes, e.intake_id, it.label as intake_label,
           case when e.status = 'draft' then 'draft'
                when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
                when e.opens_at is not null and e.opens_at > now() then 'scheduled'
                else 'active' end as phase
    from public.portal_exams e left join public.courses c on c.code = e.course_code
    left join public.intakes it on it.id = e.intake_id
  ), cand as (
    select exam_id, count(*) as n,
      count(*) filter (where enrolment in ('enrolled','registered')) as enrolled,
      count(*) filter (where enrolment = 'registered') as registered,
      count(*) filter (where enrolment = 'other_course') as other_course,
      count(*) filter (where enrolment in ('applicant','external')) as not_enrolled
    from public.portal_exam_candidates where exam_id in (select id from ex) group by exam_id
  ), att as (
    select a.exam_id,
      count(*) as started,
      count(*) filter (where a.status <> 'in_progress') as submitted,
      count(*) filter (where a.status <> 'in_progress' and (a.status = 'submitted' or a.needs_marking)) as to_mark,
      count(*) filter (where a.status = 'graded' and not a.needs_marking) as marked,
      round(avg(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then a.final_score * 100 / a.max_score end), 1) as avg_pct,
      max(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then round(a.final_score * 100 / a.max_score, 1) end) as high_pct,
      min(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then round(a.final_score * 100 / a.max_score, 1) end) as low_pct,
      count(*) filter (where a.status = 'graded' and not a.needs_marking and e.pass_mark is not null) as pass_den,
      count(*) filter (where a.status = 'graded' and not a.needs_marking and e.pass_mark is not null and a.final_score >= e.pass_mark) as passed,
      count(*) filter (where a.proctor_warnings > 0) as flagged,
      count(*) filter (where a.auto_submit_reason is not null) as auto_submitted
    from public.portal_exam_attempts a join ex e on e.id = a.exam_id
    group by a.exam_id
  )
  select jsonb_build_object('generated_at', now(), 'exams', coalesce(jsonb_agg(jsonb_build_object(
      'id', ex.id, 'title', ex.title, 'course_code', ex.course_code, 'course_name', ex.course_name, 'category', ex.category,
      'status', ex.status, 'created_by_name', ex.created_by_name, 'mine', ex.created_by = auth.uid(),
      'results_published', ex.results_published_at is not null, 'supervised', ex.proctoring_enabled, 'created_at', ex.created_at,
      'opens_at', ex.opens_at, 'closes_at', ex.closes_at, 'duration_minutes', ex.duration_minutes, 'phase', ex.phase,
      'candidates', coalesce(cand.n, 0), 'enrolled_candidates', coalesce(cand.enrolled, 0), 'registered_candidates', coalesce(cand.registered, 0),
      'intake_id', ex.intake_id, 'intake_label', ex.intake_label,
      'other_course_candidates', coalesce(cand.other_course, 0), 'not_enrolled_candidates', coalesce(cand.not_enrolled, 0), 'started', coalesce(att.started, 0), 'submitted', coalesce(att.submitted, 0),
      'to_mark', coalesce(att.to_mark, 0), 'marked', coalesce(att.marked, 0), 'avg_pct', att.avg_pct,
      'high_pct', att.high_pct, 'low_pct', att.low_pct, 'pass_den', coalesce(att.pass_den, 0), 'passed', coalesce(att.passed, 0),
      'flagged', coalesce(att.flagged, 0), 'auto_submitted', coalesce(att.auto_submitted, 0)
    ) order by ex.created_at desc), '[]'::jsonb))
  from ex left join cand on cand.exam_id = ex.id left join att on att.exam_id = ex.id
$$;
revoke all on function public.portal_exam_analytics() from public, anon;
grant execute on function public.portal_exam_analytics() to authenticated;

-- ---------- the signed-in student's Exam Portal exams ----------
-- Published or closed exams the student is registered for (matched by account), with their
-- attempt status and, once the tutor publishes results, the score. No questions or answers.
create or replace function public.student_portal_exams()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'exam_id', e.id, 'title', e.title, 'course_code', e.course_code, 'course_name', co.name, 'intake_label', it.label,
      'opens_at', e.opens_at, 'closes_at', e.closes_at, 'duration_minutes', e.duration_minutes,
      'status', e.status, 'candidate_ref', c.candidate_ref, 'enrolment', c.enrolment,
      'attempt_status', a.status, 'submitted_at', a.submitted_at,
      'results_published', e.results_published_at is not null,
      'score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end,
      'max_score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end,
      'passed', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end
    ) order by coalesce(e.opens_at, e.created_at) desc), '[]'::jsonb)
  from public.portal_exam_candidates c
  join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
  left join public.courses co on co.code = e.course_code
  left join public.intakes it on it.id = e.intake_id
  left join lateral (select * from public.portal_exam_attempts x where x.exam_id = e.id and x.candidate_id = c.id order by x.started_at desc limit 1) a on true
  where auth.uid() is not null and c.user_id = auth.uid()
$$;
revoke all on function public.student_portal_exams() from public, anon;
grant execute on function public.student_portal_exams() to authenticated;
