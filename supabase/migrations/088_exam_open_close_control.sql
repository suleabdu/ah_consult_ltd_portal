-- 088_exam_open_close_control.sql
-- One place to open and close exams (the "Open and close" tab in the exam manager).
--   - Opening an exam publishes it (if it is a draft) and opens it now, or at a chosen time,
--     until a chosen closing time. Once open it stays open for every candidate on it until
--     the closing time.
--   - When the closing time passes the exam closes by itself: a job every minute marks it
--     closed (pg_cron), and the list below does the same whenever anyone opens it.
--   - Closing early (administrators, with a reason) sets the closing time to now; attempts
--     still running end at once and are submitted automatically.
--   - Each candidate's time is the exam's time allowed from the moment they press Start,
--     never past the closing time (portal_exam_start, migration 082). The server enforces
--     it; the exam screen counts down to it and submits automatically when it runs out.
-- Permissions follow migration 084: whoever manages an exam can open a draft; only an
-- administrator can close, reopen or change the times of an exam that is already published.

-- ---------- automatic closing ----------
create or replace function public.portal_exam_close_elapsed()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := 0; x record;
begin
  for x in select id, title from public.portal_exams where status = 'published' and closes_at is not null and closes_at <= now() for update skip locked loop
    perform set_config('ahct.portal_exam_status', 'on', true);
    update public.portal_exams set status = 'closed' where id = x.id;
    perform set_config('ahct.portal_exam_status', '', true);
    insert into public.audit_log(actor, actor_name, action, target, note)
    values (null, 'System', 'portal_exam_auto_closed', x.id::text, x.title || ' closed automatically at its closing time');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.portal_exam_close_elapsed() from public, anon, authenticated;
grant execute on function public.portal_exam_close_elapsed() to service_role;

do $$ begin perform cron.unschedule('exam-auto-close'); exception when others then null; end $$;
do $$ begin perform cron.schedule('exam-auto-close', '* * * * *', 'select public.portal_exam_close_elapsed()');
exception when others then raise notice 'pg_cron is not available; exams still close when anyone opens the exam list or the Exam Portal.'; end $$;

-- ---------- the list for the "Open and close" tab ----------
create or replace function public.portal_exam_control_list()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from public.staff where id = auth.uid()) then raise exception 'Staff access required.'; end if;
  perform public.portal_exam_close_elapsed();
  return jsonb_build_object('server_now', now(), 'is_admin', public.is_admin(), 'exams', coalesce((
    select jsonb_agg(x order by x.sort_key, x.opens_at nulls last, x.title) from (
      select e.id, e.title, e.course_code, c.name as course_name, e.status, e.opens_at, e.closes_at, e.duration_minutes,
        e.created_by_name,
        case when e.status = 'draft' then 'draft'
             when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
             when e.opens_at is not null and e.opens_at > now() then 'scheduled'
             else 'open' end as state,
        case when e.status = 'published' and (e.opens_at is null or e.opens_at <= now()) then 0
             when e.status = 'published' then 1 when e.status = 'draft' then 2 else 3 end as sort_key,
        (select count(*) from public.portal_exam_candidates k where k.exam_id = e.id) as candidates,
        (select count(*) from public.portal_exam_questions q where q.exam_id = e.id) as questions,
        (select count(*) from public.portal_exam_attempts a where a.exam_id = e.id and a.status = 'in_progress' and a.deadline_at > now()) as sitting,
        (select count(distinct a.candidate_id) from public.portal_exam_attempts a where a.exam_id = e.id and a.status <> 'in_progress') as submitted
      from public.portal_exams e left join public.courses c on c.code = e.course_code
      where public.portal_exam_can_manage(e.id)
    ) x), '[]'::jsonb));
end $$;
revoke all on function public.portal_exam_control_list() from public, anon;
grant execute on function public.portal_exam_control_list() to authenticated;

-- ---------- open ----------
create or replace function public.portal_exam_open(p_exam uuid, p_closes timestamptz, p_opens timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; v_opens timestamptz := coalesce(p_opens, now()); who text;
begin
  select * into e from public.portal_exams where id = p_exam for update;
  if not found or not public.portal_exam_can_manage(p_exam) then raise exception 'Exam not found or not yours to manage.'; end if;
  if e.status <> 'draft' and not public.is_admin() then
    raise exception 'This exam has been published. Only an administrator can reopen it or change its times. Contact an administrator.';
  end if;
  if p_closes is null then raise exception 'Choose when the exam closes.'; end if;
  if v_opens < now() - interval '1 minute' then v_opens := now(); end if;
  if p_closes <= now() then raise exception 'The closing time must be in the future.'; end if;
  if p_closes <= v_opens then raise exception 'The closing time must be after the opening time.'; end if;
  if p_closes < v_opens + make_interval(mins => e.duration_minutes) then
    raise exception 'Leave at least the time allowed (% minutes) between opening and closing, so candidates can finish.', e.duration_minutes;
  end if;
  update public.portal_exams set opens_at = v_opens, closes_at = p_closes where id = p_exam;
  if e.status <> 'published' then
    perform public.portal_exam_set_status(p_exam, 'published');   -- checks questions, answers and candidates
  end if;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_opened', p_exam::text,
    e.title || ': open ' || to_char(v_opens at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || ' to ' || to_char(p_closes at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI'));
  return jsonb_build_object('id', p_exam, 'opens_at', v_opens, 'closes_at', p_closes, 'status', 'published');
end $$;
revoke all on function public.portal_exam_open(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.portal_exam_open(uuid, timestamptz, timestamptz) to authenticated;

-- ---------- close early ----------
create or replace function public.portal_exam_close_now(p_exam uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; n integer; r record; who text; reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into e from public.portal_exams where id = p_exam for update;
  if not found or not public.portal_exam_can_manage(p_exam) then raise exception 'Exam not found or not yours to manage.'; end if;
  if not public.is_admin() then raise exception 'Only an administrator can close an exam before its closing time. Contact an administrator.'; end if;
  if e.status <> 'published' then raise exception 'Only an open or scheduled exam can be closed.'; end if;
  if reason is null or length(reason) < 5 then raise exception 'Give a reason (at least 5 characters) for closing the exam early.'; end if;
  n := 0;
  for r in select id from public.portal_exam_attempts where exam_id = p_exam and status = 'in_progress' for update loop
    update public.portal_exam_attempts set status = 'submitted', submitted_at = now(), deadline_at = least(deadline_at, now()), auto_submitted = true,
      auto_submit_reason = 'Submitted automatically when the exam was closed early.', session_hash = null, session_expires_at = null
    where id = r.id;
    perform public.portal_exam_recompute(r.id); n := n + 1;
  end loop;
  -- A scheduled exam that is closed before it opens keeps a valid window (opening before closing).
  update public.portal_exams set closes_at = now(), opens_at = least(coalesce(opens_at, now()), now() - interval '1 second') where id = p_exam;
  perform set_config('ahct.portal_exam_status', 'on', true);
  perform public.portal_exam_set_status(p_exam, 'closed');
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_closed_early', p_exam::text,
    e.title || case when n > 0 then '; ' || n || ' attempt(s) in progress submitted automatically' else '' end || '. Reason: ' || reason);
  return jsonb_build_object('id', p_exam, 'status', 'closed', 'attempts_ended', n);
end $$;
revoke all on function public.portal_exam_close_now(uuid, text) from public, anon;
grant execute on function public.portal_exam_close_now(uuid, text) to authenticated;
