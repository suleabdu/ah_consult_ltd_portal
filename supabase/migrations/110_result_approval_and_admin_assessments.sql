-- V20.22: results are approved, then published, by the Academic Coordinator or an Exam Officer and nobody else.
-- Administrators can add assessments themselves: marks for one student with a note, and assignments for a tutor's course.
-- (Registers, course notes and exams already accept administrators.)

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. the Exam Officer ----------
update public.staff_roles set name = 'Academic Coordinator', updated_at = now() where code = 'academic' and name = 'Academic';
insert into public.staff_roles(code, name, description, dashboard_modules, is_system, duties, dashboard_highlight) values
  ('exam_officer', 'Exam Officer', 'Checks, approves and publishes course results.', array['results','courses','intakes'], true,
   'Check the marks tutors and administrators enter. Send a result back when it needs correcting. Approve complete results and publish them to students. Keep marks confidential until they are published.',
   'Release accurate results on time.')
on conflict (code) do update set is_system = true, name = excluded.name, updated_at = now();
insert into public.role_permissions(role, module, level) values ('exam_officer','results','write'), ('exam_officer','courses','read'), ('exam_officer','intakes','read')
on conflict (role, module) do update set level = case when excluded.module = 'results' then 'write' else public.role_permissions.level end;

-- Uploading and reopening stay with whoever has the permission. Approving and publishing also need one of the two roles.
create or replace function public.results_can(p_action text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_write('results') and public.action_allowed('results.' || p_action)
    and (p_action <> 'publish' or public.has_role('academic', 'exam_officer')), false) $$;

-- ---------- 2. approval ----------
alter table public.exam_results
  add column approved_at timestamptz,
  add column approved_by uuid references auth.users(id) on delete set null,
  add column returned_at timestamptz,
  add column staff_note text check (staff_note is null or char_length(staff_note) <= 500);
comment on column public.exam_results.staff_note is 'For staff only: a note with the marks, or why the result was sent back. Never shown to the student.';
update public.exam_results set approved_at = published_at, approved_by = published_by where published_at is not null;

-- An approval covers the exact marks that were approved. If a mark changes, or a published result is reopened, it must be approved again.
create function public.exam_results_keep_approval() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare changed boolean := (new.attendance, new.ca, new.exams, new.exam_obj, new.exam_prac, new.grading_model, new.scheme_id) is distinct from (old.attendance, old.ca, old.exams, old.exam_obj, old.exam_prac, old.grading_model, old.scheme_id);
begin
  if changed or (old.published_at is not null and new.published_at is null) then
    if new.published_at is null then new.approved_at := null; new.approved_by := null; end if;
    if changed then new.returned_at := null; end if;
  end if;
  return new;
end $$;
create trigger b_exam_results_approval before update on public.exam_results for each row execute function public.exam_results_keep_approval();

create function public.results_approve(p_results uuid[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; n int;
begin
  if not public.results_can('publish') then raise exception using errcode = '42501', message = 'Only the Academic Coordinator or an Exam Officer can approve results.'; end if;
  if p_results is null or cardinality(p_results) not between 1 and 3000 then raise exception using errcode = '22023', message = 'Choose the results to approve.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  with done as (
    update public.exam_results set approved_at = now(), approved_by = auth.uid(), returned_at = null
    where id = any (p_results) and published_at is null and approved_at is null and grading_model <> 'needs_review'
      and (grading_model <> 'attendance_ca_exams_40_30_30' or num_nulls(attendance, ca, exams) = 0) returning id, application_id, course_code, total),
  logged as (insert into public.audit_log(actor, actor_name, action, target, note)
    select auth.uid(), who, 'result_approved', id::text, application_id || ':' || course_code || '; total=' || coalesce(total::text, '-') from done returning 1)
  select count(*) into n from logged;
  return n;
end $$;

create function public.results_send_back(p_result uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; r public.exam_results;
begin
  if not public.results_can('publish') then raise exception using errcode = '42501', message = 'Only the Academic Coordinator or an Exam Officer can send a result back.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 10 and 500 then raise exception using errcode = '22023', message = 'Say what needs correcting, in 10 to 500 characters.'; end if;
  select * into r from public.exam_results where id = p_result for update;
  if not found then raise exception using errcode = 'P0002', message = 'Result not found.'; end if;
  if r.published_at is not null then raise exception using errcode = '22023', message = 'This result is published. Reopen it instead.'; end if;
  update public.exam_results set approved_at = null, approved_by = null, returned_at = now(), staff_note = trim(p_reason) where id = p_result;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, 'result_sent_back', p_result::text, trim(p_reason));
end $$;

do $$ declare f text; m constant text := 'You do not have permission to publish results.'; begin
  foreach f in array array['public.publish_result(uuid)', 'public.results_publish(uuid[])'] loop perform pg_temp.patch(f, m, 'Only the Academic Coordinator or an Exam Officer can publish results.'); end loop;
end $$;
select pg_temp.patch('public.publish_result(uuid)', '  update public.exam_results set published_at = now()', $a$  if r.approved_at is null then raise exception using errcode = '22023', message = 'Approve this result before publishing it.'; end if;
  update public.exam_results set published_at = now()$a$);
select pg_temp.patch('public.results_publish(uuid[])', 'and published_at is null and grading_model', 'and published_at is null and approved_at is not null and grading_model');

-- How many results wait for the coordinator or exam officer (their Home page).
create function public.results_waiting()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.results_can('publish') then (
    select jsonb_build_object('approve', count(*) filter (where e.approved_at is null), 'publish', count(*) filter (where e.approved_at is not null))
    from public.exam_results e join public.applications a on a.id = e.application_id and a.admission_decision = 'approved' and a.student_id is not null and a.admin_archived_at is null
      join public.application_courses ac on ac.application_id = a.id and ac.course_code = e.course_code and not coalesce(ac.deferred, false)
    where e.published_at is null and e.returned_at is null and e.grading_model <> 'needs_review' and (e.grading_model <> 'attendance_ca_exams_40_30_30' or num_nulls(e.attendance, e.ca, e.exams) = 0))
  else '{"approve":0,"publish":0}'::jsonb end $$;

-- ---------- 3. marks typed for one student ----------
create function public.results_save(p_application uuid, p_course text, p_attendance int, p_ca int, p_exams int, p_note text default null, p_rules int default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old_ public.exam_results%rowtype; g public.grading_schemes%rowtype; who text; portal int; mark int; note_ text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.results_can('upload') then raise exception using errcode = '42501', message = 'You do not have permission to enter marks.'; end if;
  if not exists (select 1 from public.application_courses ac join public.applications a on a.id = ac.application_id where ac.application_id = p_application and ac.course_code = p_course and not coalesce(ac.deferred, false)
      and a.admission_decision = 'approved' and a.student_id is not null and a.admin_archived_at is null) then raise exception using errcode = '22023', message = 'The student is not active on this course.'; end if;
  if char_length(note_) > 500 then raise exception using errcode = '22023', message = 'Keep the note to 500 characters.'; end if;
  if num_nonnulls(p_attendance, p_ca, p_exams) = 0 then raise exception using errcode = '22023', message = 'Enter at least one mark.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || p_course, 0));
  select * into g from public.grading_schemes where id = public.grading_for(p_application, p_course);
  if p_rules is not null and p_rules <> g.id then raise exception using errcode = '22023', message = 'The score limits have changed. Refresh the page and enter the marks again.'; end if;
  if p_attendance not between 0 and g.attendance_max or p_ca not between 0 and g.ca_max or p_exams not between 0 and g.exams_max then
    raise exception using errcode = '22023', message = format('Scores must be Attendance 0-%s, CA 0-%s and Exams 0-%s.', g.attendance_max, g.ca_max, g.exams_max); end if;
  portal := public.course_exam_mark(p_application, p_course); mark := coalesce(p_exams, portal);
  select * into old_ from public.exam_results where application_id = p_application and course_code = p_course for update;
  if old_.published_at is not null or old_.locked_at is not null then raise exception using errcode = '22023', message = 'This result is published. Reopen it before changing a mark.'; end if;
  if old_.id is null then
    insert into public.exam_results(application_id, course_code, attendance, ca, exams, exams_source, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at, staff_note)
      values (p_application, p_course, p_attendance, p_ca, mark, case when mark = portal then 'exam_portal' else 'manual' end, 0, 0, 'attendance_ca_exams_40_30_30', auth.uid(), 1, now(), note_);
  else
    update public.exam_results set attendance = p_attendance, ca = p_ca, exams = mark, exams_source = case when mark = portal then 'exam_portal' else 'manual' end,
      exam_obj = 0, exam_prac = 0, grading_model = 'attendance_ca_exams_40_30_30', graded_by = auth.uid(), updated_at = now(), revision_no = coalesce(revision_no, 1) + 1, staff_note = note_ where id = old_.id;
  end if;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, case when old_.id is null then 'result_saved' else 'result_revised' end, p_application || ':' || p_course,
    format('typed by staff; attendance=%s; ca=%s; exams=%s; before=%s/%s/%s', coalesce(p_attendance::text, 'not entered'), coalesce(p_ca::text, 'not entered'), coalesce(mark::text, 'not entered'), coalesce(old_.attendance::text, '-'), coalesce(old_.ca::text, '-'), coalesce(old_.exams::text, '-')));
end $$;

revoke all on function public.results_approve(uuid[]), public.results_send_back(uuid, text), public.results_waiting(), public.results_save(uuid, text, int, int, int, text, int) from public, anon;
grant execute on function public.results_approve(uuid[]), public.results_send_back(uuid, text), public.results_waiting(), public.results_save(uuid, text, int, int, int, text, int) to authenticated;
revoke all on function public.exam_results_keep_approval() from public, anon, authenticated;

select pg_temp.patch('public.results_overview(uuid,text)', 'e.total, e.band, e.scheme_id,', 'e.total, e.band, e.scheme_id, e.approved_at, (select s.full_name from public.staff s where s.id = e.approved_by) approved_by_name, e.returned_at, e.staff_note,');
select pg_temp.patch('public.tutor_roster()', 'er.total,er.band,er.scheme_id,', 'er.total,er.band,er.scheme_id,er.approved_at,er.returned_at,er.staff_note,');

-- ---------- 4. assignments set by the administrator or coordinator, for a tutor who teaches the course ----------
create policy assignments_coordinator_set on public.assignments for all to authenticated
  using (public.has_role('administrator', 'academic'))
  with check (public.has_role('administrator', 'academic') and exists (select 1 from public.lecturer_courses lc where lc.lecturer_id = assignments.lecturer_id and lc.course_code = assignments.course_code));
