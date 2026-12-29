-- V20.31: put right marks that were entered by mistake.
--   Clear: the course goes back to "no marks yet" for that student.
--   Move:  marks typed under the wrong course go to the right course of the same student.
-- Both need a reason, and the old marks stay in the activity log. A published result is reopened first.
-- A mark that came from the Exam Portal belongs to its course: it stays, or comes back by itself.

create function public.results_can_correct(p_course text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.results_can('upload'), false) or (public.has_role('tutor') and exists (select 1 from public.lecturers l join public.lecturer_courses lc on lc.lecturer_id = l.id where l.user_id = auth.uid() and l.is_active and lc.course_code = p_course)) $$;

create function public.results_clear(p_application uuid, p_course text, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.exam_results%rowtype;
begin
  if not public.results_can_correct(p_course) then raise exception using errcode = '42501', message = 'You do not have permission to clear marks for this course.'; end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 5 and 300 then raise exception using errcode = '22023', message = 'Say why the marks are being cleared, in 5 to 300 characters.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || p_course, 0));
  select * into r from public.exam_results where application_id = p_application and course_code = p_course for update;
  if not found then raise exception using errcode = 'P0002', message = 'There are no marks to clear on this course.'; end if;
  if r.published_at is not null or r.locked_at is not null then raise exception using errcode = '22023', message = 'This result is published. Reopen it before clearing the marks.'; end if;
  delete from public.exam_results where id = r.id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'result_cleared', p_application || ':' || p_course,
    format('attendance=%s; ca=%s; exams=%s; reason: %s', coalesce(r.attendance::text, '-'), coalesce(r.ca::text, '-'), coalesce(r.exams::text, '-'), trim(p_reason)));
  perform public.course_exam_sync(p_application, p_course);
end $$;

-- The student's other courses that marks can be moved to.
create function public.results_move_targets(p_application uuid, p_course text) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.results_can_correct(p_course) then raise exception using errcode = '42501', message = 'You do not have permission to move marks from this course.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'level', c.category) order by c.name, c.code) from public.application_courses ac join public.courses c on c.code = ac.course_code
    left join public.exam_results e on e.application_id = ac.application_id and e.course_code = ac.course_code
    where ac.application_id = p_application and ac.course_code <> p_course and not coalesce(ac.deferred, false) and public.results_can_correct(ac.course_code)
      and (e.id is null or (e.published_at is null and e.locked_at is null and num_nonnulls(e.attendance, e.ca, case when e.exams_source = 'exam_portal' then null else e.exams end) = 0))), '[]'::jsonb);
end $$;

create function public.results_move(p_application uuid, p_from text, p_to text, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.exam_results%rowtype; typed int; g public.grading_schemes%rowtype;
begin
  if not public.results_can_correct(p_from) or not public.results_can_correct(p_to) then raise exception using errcode = '42501', message = 'You do not have permission to move marks between these courses.'; end if;
  if not exists (select 1 from jsonb_array_elements(public.results_move_targets(p_application, p_from)) t where t->>'code' = p_to) then
    raise exception using errcode = '22023', message = 'Marks can only be moved to another active course of this student that has no marks yet.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || least(p_from, p_to), 0));
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || greatest(p_from, p_to), 0));
  select * into r from public.exam_results where application_id = p_application and course_code = p_from for update;
  if not found then raise exception using errcode = 'P0002', message = 'There are no marks to move on this course.'; end if;
  typed := case when r.exams_source = 'exam_portal' then null else r.exams end;
  if num_nonnulls(r.attendance, r.ca, typed) = 0 then raise exception using errcode = '22023', message = 'This mark came from the Exam Portal, so it belongs to this course.'; end if;
  select * into g from public.grading_schemes where id = public.grading_for(p_application, p_to);
  if r.attendance > g.attendance_max or r.ca > g.ca_max or typed > g.exams_max then
    raise exception using errcode = '22023', message = format('The other course has lower limits: Attendance 0-%s, CA 0-%s and Exams 0-%s. Clear the marks and enter them again.', g.attendance_max, g.ca_max, g.exams_max); end if;
  perform public.results_clear(p_application, p_from, coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Entered under the wrong course') || ' (moved to ' || p_to || ')');
  if public.has_role('tutor') then perform public.tutor_save_result(p_application, p_to, r.attendance, r.ca, typed);
  else perform public.results_save(p_application, p_to, r.attendance, r.ca, typed, r.staff_note); end if;
end $$;
revoke all on function public.results_can_correct(text) from public, anon, authenticated;
revoke all on function public.results_clear(uuid, text, text), public.results_move_targets(uuid, text), public.results_move(uuid, text, text, text) from public, anon;
grant execute on function public.results_clear(uuid, text, text), public.results_move_targets(uuid, text), public.results_move(uuid, text, text, text) to authenticated;
