-- 087_internal_student_registration.sql
-- 1. Candidate search across every record: students (admission approved), applicants
--    (including internal registrations awaiting approval), and people who only ever sat
--    an exam (not registered), across all exams. Server-side filters: all, students,
--    on_course, applicants, not_registered, on_exam. Returns at most 50 rows plus counts.
-- 2. Internal registration ("Register student" in the exam manager). Staff choose a
--    category, courses and an intake; the person gets a Student Hub account (created by the
--    exam-portal function with the service role) and a submitted application marked
--    source = internal_registration, with no student ID yet. It appears in Applications for
--    coordinators, registrars and administrators to review.
-- 3. When admission is approved:
--      - the student ID is issued from the intake's sequence (as for online applications);
--      - the admission letter becomes available in the student's portal;
--      - every exam candidate record for that person is relinked to the new student ID, so
--        the ID is the Exam Portal sign-in from then on;
--      - an account activation is queued: the exam-portal function sets the student ID as
--        the Student Portal password (only for accounts that have never signed in), with a
--        forced password change at first sign-in.
--    Tutors and other roles see the student through the existing rule (admission approved).

-- ---------- relink bypass for the candidate guards ----------
create or replace function public.portal_exam_candidates_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' and current_setting('ahct.portal_exam_remove', true) = 'on' then return old; end if;
  if tg_op = 'UPDATE' and current_setting('ahct.portal_exam_relink', true) = 'on' then
    new.candidate_ref := trim(new.candidate_ref); return new;
  end if;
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
revoke all on function public.portal_exam_candidates_guard() from public, anon, authenticated;

create or replace function public.portal_exam_published_children_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare st text; ex uuid := case when tg_op = 'DELETE' then old.exam_id else new.exam_id end;
begin
  if auth.uid() is null or public.is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  -- The approved student's new ID replaces their exam sign-in ID (governed, see below).
  if tg_table_name = 'portal_exam_candidates' and tg_op = 'UPDATE' and current_setting('ahct.portal_exam_relink', true) = 'on' then return new; end if;
  select status into st from public.portal_exams where id = ex;
  if st is null or st = 'draft' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'portal_exam_candidates' and tg_op = 'UPDATE'
     and (new.exam_id, new.full_name, new.email, new.candidate_ref, new.extra_attempts)
         is not distinct from (old.exam_id, old.full_name, old.email, old.candidate_ref, old.extra_attempts) then
    return new;  -- automatic student-record links
  end if;
  raise exception 'This exam has been published. Only an administrator can change its % now. Contact an administrator to correct anything.',
    case when tg_table_name = 'portal_exam_questions' then 'questions' else 'candidates' end;
end $$;
revoke all on function public.portal_exam_published_children_guard() from public, anon;

-- ---------- 1. search across all records ----------
drop function if exists public.portal_exam_candidate_search(uuid, text, integer);
create or replace function public.portal_exam_candidate_search(p_exam uuid, p_query text default '', p_filter text default 'all', p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; q text := lower(trim(coalesce(p_query, ''))); f text := coalesce(nullif(p_filter, ''), 'all');
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 50); out jsonb;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot add candidates to this exam.'; end if;
  if f not in ('all','students','on_course','applicants','not_registered','on_exam') then raise exception 'Unknown filter.'; end if;
  select * into e from public.portal_exams where id = p_exam;
  with apps as (
    select distinct on (lower(pr.email)) lower(pr.email) as email,
      coalesce(nullif(trim(concat_ws(' ', ap.form_data->>'firstName', ap.form_data->>'surname')), ''), pr.full_name, pr.email) as name,
      ap.student_id as ref,
      case when ap.admission_decision = 'approved' and ap.student_id is not null then 'student'
           when ap.form_data->>'source' = 'internal_registration' and ap.student_id is null then 'pending_registration'
           else 'applicant' end as kind,
      exists (select 1 from public.application_courses ac where ac.application_id = ap.id and ac.course_code = e.course_code) as on_course,
      (select string_agg(coalesce(c.name, ac.course_code), ', ' order by ac.course_code) from public.application_courses ac
         left join public.courses c on c.code = ac.course_code where ac.application_id = ap.id) as detail
    from public.applications ap join public.profiles pr on pr.id = ap.user_id
    where ap.status not in ('rejected','expired') and pr.email is not null
    order by lower(pr.email), (ap.admission_decision = 'approved') desc, ap.created_at desc
  ), outsiders as (
    select distinct on (c.email) c.email, c.full_name as name, c.candidate_ref as ref, 'not_registered'::text as kind,
      false as on_course, 'Exam candidate: ' || x.title as detail
    from public.portal_exam_candidates c join public.portal_exams x on x.id = c.exam_id
    where not exists (select 1 from apps a where a.email = c.email)
    order by c.email, c.created_at desc
  ), people as (
    select * from apps union all select * from outsiders
  ), matched as (
    select p.*, exists (select 1 from public.portal_exam_candidates k where k.exam_id = p_exam and k.email = p.email) as on_exam
    from people p
    where q = '' or lower(p.name) like '%' || q || '%' or p.email like '%' || q || '%' or lower(coalesce(p.ref, '')) like '%' || q || '%'
  ), picked as (
    select * from matched m
    where f = 'all' or (f = 'students' and m.kind = 'student') or (f = 'on_course' and m.on_course)
       or (f = 'applicants' and m.kind in ('applicant','pending_registration')) or (f = 'not_registered' and m.kind = 'not_registered')
       or (f = 'on_exam' and m.on_exam)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(r)) from (select * from picked
        order by on_exam, on_course desc, case kind when 'student' then 0 when 'pending_registration' then 1 when 'applicant' then 2 else 3 end, name
        limit lim) r), '[]'::jsonb),
    'total', (select count(*) from picked),
    'counts', jsonb_build_object(
      'all', (select count(*) from matched),
      'students', (select count(*) from matched where kind = 'student'),
      'on_course', (select count(*) from matched where on_course),
      'applicants', (select count(*) from matched where kind in ('applicant','pending_registration')),
      'not_registered', (select count(*) from matched where kind = 'not_registered'),
      'on_exam', (select count(*) from matched where on_exam)))
  into out;
  return out;
end $$;
revoke all on function public.portal_exam_candidate_search(uuid, text, text, integer) from public, anon;
grant execute on function public.portal_exam_candidate_search(uuid, text, text, integer) to authenticated;

-- ---------- 2. internal registration ----------
-- Choices for the Register student form: active courses (with category) and open intakes.
create or replace function public.internal_registration_options()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from public.staff where id = auth.uid()) then raise exception 'Staff access required.'; end if;
  return jsonb_build_object(
    'courses', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'category', category, 'fee_ngn', fee_ngn) order by category, name)
                         from public.courses where coalesce(is_active, true)), '[]'::jsonb),
    'intakes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label) order by year desc, month desc)
                         from public.intakes where coalesce(is_active, true)), '[]'::jsonb));
end $$;
revoke all on function public.internal_registration_options() from public, anon;
grant execute on function public.internal_registration_options() to authenticated;

-- Precheck as the signed-in staff member (called by the exam-portal function before it
-- creates any account): permission, and that the person is not already a student/applicant.
create or replace function public.internal_registration_precheck(p_exam uuid, p_email text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v record;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot register students for this exam.'; end if;
  if exists (select 1 from public.staff where lower(email) = v_email) then raise exception 'That email belongs to a staff account and cannot be registered as a student.'; end if;
  select ap.student_id, ap.admission_decision, ap.form_data->>'source' as source into v
  from public.applications ap join public.profiles pr on pr.id = ap.user_id
  where lower(pr.email) = v_email and ap.status not in ('rejected','expired')
  order by (ap.admission_decision = 'approved') desc, ap.created_at desc limit 1;
  if found then
    if v.admission_decision = 'approved' and v.student_id is not null then raise exception 'This person is already a registered student (%).', v.student_id; end if;
    if v.source = 'internal_registration' then raise exception 'This person has already been registered and is waiting for admission approval.'; end if;
    raise exception 'This person already has an application in progress. Review it in Applications.';
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.internal_registration_precheck(uuid, text) from public, anon;
grant execute on function public.internal_registration_precheck(uuid, text) to authenticated;

create or replace function public.internal_register_student(p_actor uuid, p_exam uuid, p_user uuid, p_name text, p_email text,
  p_phone text, p_category text, p_courses text[], p_intake uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text := lower(trim(coalesce(p_email, ''))); v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_first text; v_last text; v_total int; a_id uuid; who text; n int; bad text;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform public.internal_registration_precheck(p_exam, v_email);
  if length(v_name) < 2 then raise exception 'Enter the student''s full name.'; end if;
  if not exists (select 1 from auth.users where id = p_user and lower(email) = v_email) then raise exception 'The account does not match this email.'; end if;
  if not exists (select 1 from public.intakes where id = p_intake) then raise exception 'Choose an intake.'; end if;
  n := coalesce(array_length(p_courses, 1), 0);
  if n = 0 then raise exception 'Choose at least one course.'; end if;
  select string_agg(x, ', ') into bad from unnest(p_courses) x
   where not exists (select 1 from public.courses c where c.code = x and coalesce(c.is_active, true) and (p_category is null or p_category = '' or c.category = p_category));
  if bad is not null then raise exception 'These courses are not available in the chosen category: %', bad; end if;
  select coalesce(sum(fee_ngn), 0) into v_total from public.courses where code = any(p_courses);
  v_first := split_part(v_name, ' ', 1); v_last := nullif(trim(substr(v_name, length(v_first) + 1)), '');
  select full_name into who from public.staff where id = p_actor;
  update public.profiles set full_name = coalesce(nullif(full_name, ''), v_name), email = v_email,
    phone = coalesce(nullif(phone, ''), nullif(trim(coalesce(p_phone, '')), '')) where id = p_user;
  insert into public.applications(user_id, intake_id, status, total_ngn, submitted_at, form_data, idempotency_key)
  values (p_user, p_intake, 'submitted', v_total, now(),
    jsonb_build_object('firstName', v_first, 'surname', coalesce(v_last, v_first), 'email', v_email, 'phone', nullif(trim(coalesce(p_phone, '')), ''),
      'source', 'internal_registration', 'category', nullif(p_category, ''), 'registeredForExam', p_exam, 'registeredBy', coalesce(who, 'Staff')),
    'INT-REG-' || p_user::text || '-' || to_char(now(), 'YYYYMMDDHH24MISS'))
  returning id into a_id;
  insert into public.application_courses(application_id, course_code, fee_ngn)
  select a_id, c.code, c.fee_ngn from public.courses c where c.code = any(p_courses);
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (p_actor, coalesce(who, 'Staff'), 'student.internally_registered', a_id::text,
    'Registered internally from the exam manager; waiting for admission review (' || n || ' course' || case when n > 1 then 's' else '' end || ')');
  return jsonb_build_object('application_id', a_id, 'status', 'submitted');
end $$;
revoke all on function public.internal_register_student(uuid, uuid, uuid, text, text, text, text, text[], uuid) from public, anon, authenticated;
grant execute on function public.internal_register_student(uuid, uuid, uuid, text, text, text, text, text[], uuid) to service_role;

-- ---------- 3. approval: student ID, admission letter, exam sign-in, account activation ----------
create table if not exists public.student_account_activations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  application_id uuid not null,
  student_id text not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  outcome text
);
alter table public.student_account_activations enable row level security;
revoke all on public.student_account_activations from public, anon, authenticated;

create or replace function public.internal_registration_issue_id()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.admission_decision = 'approved' and old.admission_decision is distinct from 'approved'
     and new.student_id is null and new.form_data->>'source' = 'internal_registration' then
    new.student_id := public.next_student_id(new.intake_id);
  end if;
  return new;
end $$;
revoke all on function public.internal_registration_issue_id() from public, anon, authenticated;
drop trigger if exists applications_internal_registration_id on public.applications;
create trigger applications_internal_registration_id before update of admission_decision on public.applications
  for each row execute function public.internal_registration_issue_id();

create or replace function public.internal_registration_approved()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text; c record;
begin
  if not (new.admission_decision = 'approved' and old.admission_decision is distinct from 'approved'
          and new.student_id is not null and new.form_data->>'source' = 'internal_registration') then
    return new;
  end if;
  insert into public.student_id_reservations(student_id, intake_id, application_id)
  values (new.student_id, new.intake_id, new.id) on conflict do nothing;
  insert into public.student_documents(user_id, application_id, title, document_type, status, document_key, issued_at, metadata)
  values (new.user_id, new.id, 'Admission Letter', 'admission_letter', 'available', 'admission_letter', coalesce(new.reviewed_at, now()),
    jsonb_build_object('source', 'internal_registration'))
  on conflict (user_id, document_key) where document_key is not null
  do update set application_id = excluded.application_id, status = 'available';
  insert into public.student_account_activations(user_id, application_id, student_id)
  values (new.user_id, new.id, new.student_id)
  on conflict (user_id) do update set application_id = excluded.application_id, student_id = excluded.student_id, done_at = null, outcome = null, created_at = now();
  -- The new student ID becomes the Exam Portal sign-in for every exam this person is on.
  select lower(email) into v_email from public.profiles where id = new.user_id;
  perform set_config('ahct.portal_exam_relink', 'on', true);
  update public.portal_exam_candidates set candidate_ref = new.student_id
   where email = v_email and candidate_ref is distinct from new.student_id;
  perform set_config('ahct.portal_exam_relink', 'off', true);
  insert into public.audit_log(actor, action, target, note)
  values (auth.uid(), 'student.internal_registration_approved', new.student_id,
    'Student ID issued, admission letter available, exam sign-in updated and portal account activation queued');
  return new;
end $$;
revoke all on function public.internal_registration_approved() from public, anon, authenticated;
drop trigger if exists applications_internal_registration_approved on public.applications;
create trigger applications_internal_registration_approved after update of admission_decision on public.applications
  for each row execute function public.internal_registration_approved();

-- Pending activations, for the exam-portal function (service role) after a staff approval.
create or replace function public.student_activation_claim(p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  if not public.can_write('applications') then raise exception 'Your role cannot activate student accounts.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'student_id', student_id))
                   from (select * from public.student_account_activations where done_at is null order by created_at limit 50) x), '[]'::jsonb);
end $$;
revoke all on function public.student_activation_claim(uuid) from public, anon, authenticated;
grant execute on function public.student_activation_claim(uuid) to service_role;

create or replace function public.student_activation_done(p_user uuid, p_outcome text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.student_account_activations set done_at = now(), outcome = left(p_outcome, 200) where user_id = p_user;
$$;
revoke all on function public.student_activation_done(uuid, text) from public, anon, authenticated;
grant execute on function public.student_activation_done(uuid, text) to service_role;
