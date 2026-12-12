-- 079: course-based exam access for tutors, course rosters for candidates, and exam analytics.
--
-- Permission map after this migration (Exam Portal):
--   Super administrator, Academic Coordinator  every exam: create, edit, register candidates,
--                                              mark, publish results, delete (before anyone sits).
--   Tutor (creator)                             their own exams, as before.
--   Tutor (course)                              every exam set for a course they are assigned to in
--                                              Tutors & teaching (lecturer_courses, active tutor),
--                                              whoever created it: edit, candidates, marking,
--                                              results. Only the creator or a coordinator deletes.
--   Everyone else                               no access (candidates use the exam-portal function).
-- Students linked to a tutor are the approved, non-deferred enrolments on that tutor's courses
-- (the same rule as tutor_roster).

-- ---------- helpers ----------
create or replace function public.portal_exam_course_tutor(p_course text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select p_course is not null and auth.uid() is not null and coalesce(public.has_role('tutor'), false) and exists (
    select 1 from public.lecturers l join public.lecturer_courses lc on lc.lecturer_id = l.id
    where l.user_id = auth.uid() and l.is_active and lc.course_code = p_course)
$$;
revoke all on function public.portal_exam_course_tutor(text) from public, anon;
grant execute on function public.portal_exam_course_tutor(text) to authenticated, service_role;

create or replace function public.portal_exam_can_manage(p_exam uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.portal_exams e
    where e.id = p_exam and (public.portal_exam_coordinator()
      or (e.created_by = auth.uid() and public.portal_exam_staff())
      or public.portal_exam_course_tutor(e.course_code)))
$$;

-- ---------- exam rows ----------
drop policy if exists portal_exams_read on public.portal_exams;
create policy portal_exams_read on public.portal_exams for select to authenticated
  using (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff())
    or public.portal_exam_course_tutor(course_code));
drop policy if exists portal_exams_update on public.portal_exams;
-- A course tutor can only keep or move the exam to another course they teach.
create policy portal_exams_update on public.portal_exams for update to authenticated
  using (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff())
    or public.portal_exam_course_tutor(course_code))
  with check (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff())
    or public.portal_exam_course_tutor(course_code));
-- Delete is unchanged: creator or coordinator, and only before anyone has sat it.

create index if not exists portal_exams_course_idx on public.portal_exams(course_code);
create index if not exists lecturer_courses_course_idx on public.lecturer_courses(course_code);

-- ---------- students enrolled on a course (to register as candidates) ----------
create or replace function public.portal_exam_course_roster(p_course text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_course is null then return '[]'::jsonb; end if;
  if not (public.portal_exam_coordinator() or public.portal_exam_course_tutor(p_course)) then
    raise exception 'You can only list students on courses you manage.';
  end if;
  return coalesce((
    select jsonb_agg(x order by x.name) from (
      select distinct on (lower(pr.email)) ap.student_id,
        coalesce(nullif(trim(coalesce(ap.form_data->>'surname','') || ' ' || coalesce(ap.form_data->>'firstName','')), ''), pr.full_name) as name,
        lower(pr.email) as email, i.label as intake_label, ac.course_code
      from public.application_courses ac
      join public.applications ap on ap.id = ac.application_id and ap.admission_decision = 'approved'
      join public.profiles pr on pr.id = ap.user_id
      left join public.intakes i on i.id = ap.intake_id
      where ac.course_code = p_course and not ac.deferred and pr.email is not null
      order by lower(pr.email), ap.created_at desc
    ) x), '[]'::jsonb);
end $$;
revoke all on function public.portal_exam_course_roster(text) from public, anon;
grant execute on function public.portal_exam_course_roster(text) to authenticated;

-- ---------- analytics (only exams the caller can see; row security applies) ----------
create or replace function public.portal_exam_analytics()
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with ex as (
    select e.id, e.title, e.course_code, c.name as course_name, c.category, e.status, e.created_by,
           e.created_by_name, e.pass_mark, e.results_published_at, e.proctoring_enabled, e.created_at,
           e.opens_at, e.closes_at, e.duration_minutes,
           case when e.status = 'draft' then 'draft'
                when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
                when e.opens_at is not null and e.opens_at > now() then 'scheduled'
                else 'active' end as phase
    from public.portal_exams e left join public.courses c on c.code = e.course_code
  ), cand as (
    select exam_id, count(*) as n from public.portal_exam_candidates where exam_id in (select id from ex) group by exam_id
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
      'candidates', coalesce(cand.n, 0), 'started', coalesce(att.started, 0), 'submitted', coalesce(att.submitted, 0),
      'to_mark', coalesce(att.to_mark, 0), 'marked', coalesce(att.marked, 0), 'avg_pct', att.avg_pct,
      'high_pct', att.high_pct, 'low_pct', att.low_pct, 'pass_den', coalesce(att.pass_den, 0), 'passed', coalesce(att.passed, 0),
      'flagged', coalesce(att.flagged, 0), 'auto_submitted', coalesce(att.auto_submitted, 0)
    ) order by ex.created_at desc), '[]'::jsonb))
  from ex left join cand on cand.exam_id = ex.id left join att on att.exam_id = ex.id
$$;
revoke all on function public.portal_exam_analytics() from public, anon;
grant execute on function public.portal_exam_analytics() to authenticated;

-- ---------- lectures planned for a tutor by an administrator ----------
-- Lectures already belong to a tutor (lecturer_id). Record who planned each one so the
-- tutor can tell their own entries from those scheduled for them.
-- The super administrator and academic coordinators may plan, move or cancel any tutor's
-- lectures (tutors keep their own policy, tutor_own).
drop policy if exists lectures_coordinator_plan on public.lectures;
create policy lectures_coordinator_plan on public.lectures for all to authenticated
  using (public.has_role('administrator','academic')) with check (public.has_role('administrator','academic'));
alter table public.lectures add column if not exists planned_by uuid references auth.users(id) on delete set null;
alter table public.lectures add column if not exists planned_by_name text;
create or replace function public.lectures_stamp_planner()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.planned_by := auth.uid();
    new.planned_by_name := (select full_name from public.staff where id = auth.uid());
  else
    new.planned_by := old.planned_by; new.planned_by_name := old.planned_by_name;
  end if;
  return new;
end $$;
revoke all on function public.lectures_stamp_planner() from public, anon, authenticated;
drop trigger if exists lectures_stamp_planner on public.lectures;
create trigger lectures_stamp_planner before insert or update on public.lectures
  for each row execute function public.lectures_stamp_planner();

-- ---------- public exam schedule on /exams ----------
-- Lets the Exam Portal tell visitors what is open now and what is coming up, or that no exam
-- is open, without signing in. Only published exams that the tutor has left listed appear,
-- and only non-sensitive details: no candidates, questions, scores or tutor names.
alter table public.portal_exams add column if not exists public_listing boolean not null default true;

create or replace function public.portal_exam_public_schedule()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with live as (
    select e.title, coalesce(c.name, e.course_code) as course, c.category, e.opens_at, e.closes_at, e.duration_minutes,
           case when (e.opens_at is null or e.opens_at <= now()) and (e.closes_at is null or e.closes_at > now()) then 'open' else 'upcoming' end as state
    from public.portal_exams e left join public.courses c on c.code = e.course_code
    where e.status = 'published' and e.public_listing
      and (e.closes_at is null or e.closes_at > now())
      and (e.opens_at is null or e.opens_at <= now() + interval '60 days')
  )
  select jsonb_build_object(
    'server_now', now(),
    'open', coalesce((select jsonb_agg(to_jsonb(l) - 'state' order by l.closes_at nulls last, l.title) from (select * from live where state = 'open' limit 20) l), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(to_jsonb(l) - 'state' order by l.opens_at, l.title) from (select * from live where state = 'upcoming' order by opens_at limit 10) l), '[]'::jsonb),
    'last_closed_at', (select max(closes_at) from public.portal_exams where status in ('published','closed') and public_listing and closes_at <= now()))
$$;
revoke all on function public.portal_exam_public_schedule() from public, anon, authenticated;
grant execute on function public.portal_exam_public_schedule() to service_role;
