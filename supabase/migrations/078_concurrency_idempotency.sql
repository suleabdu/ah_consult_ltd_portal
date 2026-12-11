-- 078: concurrency, idempotency and hot-path speed for exam sittings and rate limits.
--
-- Target: several thousand candidates sitting at once (autosave every few seconds,
-- supervision events, sign-ins) without double counting, lost answers or lock pile-ups.
--
-- 1. Autosave is ordered: each save carries a client sequence number and an older
--    save that arrives late (slow network, a second tab, a retried request) never
--    overwrites newer answers. Saves without a sequence behave as before.
-- 2. Supervision events are idempotent: each event carries an id and a retried
--    request with the same id is counted once, so a network retry can never add a
--    warning or submit an exam early.
-- 3. Rate limits clean up in small, non-blocking batches instead of an occasional
--    full-table delete inside a request, with an index for the cleanup.
-- 4. Update-heavy tables keep free space on each page (fillfactor) so the frequent
--    autosave and rate-limit updates stay HOT updates (no index rewrites).

alter table public.portal_exam_attempts add column if not exists answers_seq bigint not null default 0;
alter table public.portal_exam_attempts set (fillfactor = 80);
alter table public.rate_limits set (fillfactor = 70);
create index if not exists rate_limits_window_start_idx on public.rate_limits(window_start);

-- ---------- 1. ordered autosave ----------
drop function if exists public.portal_exam_save(text, jsonb);
create or replace function public.portal_exam_save(p_session_hash text, p_answers jsonb, p_seq bigint default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' or a.session_expires_at < now() then raise exception 'SESSION_ENDED'; end if;
  if now() > a.deadline_at + interval '30 seconds' then raise exception 'TIME_UP'; end if;
  if p_seq is not null and p_seq <= a.answers_seq then
    -- Already have this save or a newer one: acknowledge without overwriting.
    return jsonb_build_object('saved_at', coalesce(a.last_saved_at, now()), 'deadline_at', a.deadline_at, 'server_now', now(), 'stale', true);
  end if;
  update public.portal_exam_attempts
     set answers = public.portal_exam_clean_answers(a.id, p_answers), last_saved_at = now(),
         answers_seq = coalesce(p_seq, a.answers_seq)
   where id = a.id;
  return jsonb_build_object('saved_at', now(), 'deadline_at', a.deadline_at, 'server_now', now());
end $$;

-- ---------- 2. idempotent supervision events ----------
drop function if exists public.portal_exam_proctor(text, text, jsonb);
create or replace function public.portal_exam_proctor(p_session_hash text, p_kind text, p_detail jsonb, p_event_id text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; warn integer; done jsonb; label text;
  kinds constant text[] := array['tab_hidden','window_blur','fullscreen_exit','face_missing','multiple_faces','looking_away','talking','noise','camera_off','copy_paste'];
begin
  if p_event_id is not null and p_event_id !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'invalid event'; end if;
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  if p_kind = 'device_check' then
    update public.portal_exam_attempts set device_check = case when jsonb_typeof(p_detail) = 'object' and length(p_detail::text) <= 2000 then p_detail else '{}'::jsonb end where id = a.id;
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false);
  end if;
  if not (p_kind = any(kinds)) then raise exception 'invalid event'; end if;
  if not e.proctoring_enabled then
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false);
  end if;
  if p_event_id is not null and exists (select 1 from jsonb_array_elements(a.proctor_events) x where x->>'id' = p_event_id) then
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false, 'duplicate', true);
  end if;
  warn := a.proctor_warnings + 1;
  label := case p_kind
    when 'tab_hidden' then 'Left the exam tab' when 'window_blur' then 'Switched to another window'
    when 'fullscreen_exit' then 'Left full screen' when 'face_missing' then 'Face not visible'
    when 'multiple_faces' then 'More than one person in view' when 'looking_away' then 'Looking away from the screen'
    when 'talking' then 'Talking detected' when 'noise' then 'Background noise or voices' when 'camera_off' then 'Camera turned off or blocked'
    else 'Copy or paste attempted' end;
  update public.portal_exam_attempts set proctor_warnings = warn,
    proctor_events = (case when jsonb_array_length(proctor_events) >= 200 then proctor_events - 0 else proctor_events end)
      || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'kind', p_kind, 'label', label, 'warning', warn, 'id', p_event_id)))
  where id = a.id;
  if warn > e.max_warnings then
    update public.portal_exam_attempts set auto_submit_reason = 'Submitted automatically after ' || warn || ' supervision warnings (last: ' || lower(label) || ').' where id = a.id;
    done := public.portal_exam_submit(p_session_hash, null, true);
    return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', true, 'label', label, 'result', done);
  end if;
  return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', false, 'label', label);
end $$;

do $$ declare f text; begin
  foreach f in array array['portal_exam_save(text,jsonb,bigint)', 'portal_exam_proctor(text,text,jsonb,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------- 3. non-blocking rate-limit housekeeping ----------
create or replace function public.check_rate_limit(p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_hits integer;
begin
  if p_key is null or length(p_key) > 200 or coalesce(p_max, 0) < 1 or coalesce(p_window_seconds, 0) < 1 then
    return false;
  end if;
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update set
    hits         = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  if random() < 0.005 then
    -- Small batch, skipping rows other requests are using, so cleanup never blocks a request.
    delete from public.rate_limits where key in (
      select key from public.rate_limits where window_start < now() - interval '1 day'
      order by window_start limit 500 for update skip locked);
  end if;
  return v_hits <= p_max;
end $$;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
