-- 083: Administrator time extensions for the Exam Portal.
--
--  * portal_exam_extend_time lets an administrator (staff role 'administrator') extend an exam:
--      - move the closing time later;
--      - add minutes to candidates who are sitting the exam now (everyone, or one attempt);
--      - increase the time allowed for candidates who have not started yet, even after others
--        have started (only upwards; the 075/077 guard still blocks every other change).
--    A reason is required and every extension is written to the audit log.
--  * Candidates' pages pick up a new finishing time on their next autosave (the save response
--    already returns deadline_at), and check again before submitting at zero.

-- The guard allows the time allowed to increase only while portal_exam_extend_time is running.
create or replace function public.portal_exam_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := coalesce((select full_name from public.staff where id = new.created_by), new.created_by_name);
    new.status := 'draft'; new.published_at := null; new.results_published_at := null; new.results_published_by := null;
  else
    new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
    if new.status is distinct from old.status and coalesce(current_setting('ahct.portal_exam_status', true), '') <> 'on' then
      new.status := old.status; new.published_at := old.published_at;
    end if;
    if (new.results_published_at is distinct from old.results_published_at or new.results_published_by is distinct from old.results_published_by)
       and coalesce(current_setting('ahct.portal_exam_results', true), '') <> 'on' then
      new.results_published_at := old.results_published_at; new.results_published_by := old.results_published_by;
    end if;
    if exists (select 1 from public.portal_exam_attempts a where a.exam_id = old.id) and
       ((new.duration_minutes is distinct from old.duration_minutes
          and not (coalesce(current_setting('ahct.portal_exam_time', true), '') = 'on' and new.duration_minutes > old.duration_minutes))
        or new.shuffle_questions is distinct from old.shuffle_questions
        or new.proctoring_enabled is distinct from old.proctoring_enabled or new.require_camera is distinct from old.require_camera
        or new.max_warnings is distinct from old.max_warnings) then
      raise exception 'The time allowed and exam supervision rules cannot change after candidates have started this exam.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.portal_exam_extend_time(
  p_exam uuid,
  p_closes_at timestamptz default null,
  p_extra_minutes integer default 0,
  p_attempt uuid default null,
  p_new_duration integer default null,
  p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; who text; n integer := 0; extra integer := coalesce(p_extra_minutes, 0); note text := '';
begin
  if not public.is_admin() then raise exception 'Only an administrator can extend exam time.'; end if;
  select * into e from public.portal_exams where id = p_exam for update;
  if not found then raise exception 'Exam not found.'; end if;
  if extra < 0 or extra > 240 then raise exception 'Extra minutes must be between 0 and 240.'; end if;
  if p_new_duration is not null and (p_new_duration < e.duration_minutes or p_new_duration > 600) then
    raise exception 'The new time allowed must be between % and 600 minutes.', e.duration_minutes;
  end if;
  if p_closes_at is null and extra = 0 and (p_new_duration is null or p_new_duration = e.duration_minutes) then
    raise exception 'Choose a new closing time, extra minutes or a longer time allowed.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for the extension (at least 5 characters).'; end if;

  if p_closes_at is not null and p_closes_at is distinct from e.closes_at then
    if p_closes_at <= now() then raise exception 'The new closing time must be in the future.'; end if;
    if e.opens_at is not null and p_closes_at <= e.opens_at then raise exception 'The closing time must be after the opening time.'; end if;
    update public.portal_exams set closes_at = p_closes_at where id = p_exam;
    note := note || ' Closing time ' || coalesce(to_char(e.closes_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'), 'none') || ' -> ' || to_char(p_closes_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.';
  end if;

  if p_new_duration is not null and p_new_duration > e.duration_minutes then
    perform set_config('ahct.portal_exam_time', 'on', true);
    update public.portal_exams set duration_minutes = p_new_duration where id = p_exam;
    perform set_config('ahct.portal_exam_time', '', true);
    note := note || ' Time allowed ' || e.duration_minutes || ' -> ' || p_new_duration || ' minutes.';
  end if;

  if extra > 0 then
    if p_attempt is not null and not exists (select 1 from public.portal_exam_attempts
        where id = p_attempt and exam_id = p_exam and status = 'in_progress' and deadline_at > now() - interval '30 seconds') then
      raise exception 'That candidate is no longer sitting this exam.';
    end if;
    update public.portal_exam_attempts
       set deadline_at = deadline_at + make_interval(mins => extra),
           session_expires_at = greatest(coalesce(session_expires_at, deadline_at), deadline_at + make_interval(mins => extra) + interval '10 minutes')
     where exam_id = p_exam and status = 'in_progress' and deadline_at > now() - interval '30 seconds'
       and (p_attempt is null or id = p_attempt);
    get diagnostics n = row_count;
    if n = 0 then raise exception 'No candidate is sitting this exam at the moment, so there is no running time to extend.'; end if;
    note := note || ' ' || extra || ' extra minutes for ' || n || ' candidate' || case when n = 1 then '' else 's' end || ' sitting now.';
  end if;

  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Administrator'), 'portal_exam_time_extended', p_exam::text, btrim(note) || ' Reason: ' || btrim(p_reason));

  select * into e from public.portal_exams where id = p_exam;
  return jsonb_build_object('closes_at', e.closes_at, 'duration_minutes', e.duration_minutes, 'extended_attempts', n);
end $$;
revoke all on function public.portal_exam_extend_time(uuid, timestamptz, integer, uuid, integer, text) from public, anon;
grant execute on function public.portal_exam_extend_time(uuid, timestamptz, integer, uuid, integer, text) to authenticated;
