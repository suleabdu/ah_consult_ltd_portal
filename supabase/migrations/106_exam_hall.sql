-- V20.17, CBT stage 2: the exam hall. A start code given out in the hall, an attendance list with check-in, a live screen of who is
-- writing, offline or finished, and an alert when an exam is opened on a second computer.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. tables ----------
-- Kept apart from the exam itself: tutors run the hall on the day, when only administrators can still change a published exam.
create table public.portal_exam_hall (
  exam_id uuid primary key references public.portal_exams(id) on delete cascade,
  code_required boolean not null default false,
  code text constraint portal_exam_hall_code_check check (code ~ '^[0-9]{6}$'),
  code_at timestamptz,
  checkin_required boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint portal_exam_hall_code_set check (not code_required or code is not null)
);
create table public.portal_exam_attendance (
  candidate_id uuid primary key references public.portal_exam_candidates(id) on delete cascade,
  exam_id uuid not null references public.portal_exams(id) on delete cascade,
  status text not null constraint portal_exam_attendance_status_check check (status in ('present','absent')),
  seat text constraint portal_exam_attendance_seat_check check (length(seat) <= 20),
  marked_by uuid references auth.users(id) on delete set null,
  marked_by_name text,
  marked_at timestamptz not null default now()
);
create index portal_exam_attendance_exam_idx on public.portal_exam_attendance(exam_id);
create index portal_exam_attendance_marked_by_idx on public.portal_exam_attendance(marked_by);
create index portal_exam_hall_updated_by_idx on public.portal_exam_hall(updated_by);
alter table public.portal_exam_hall enable row level security;
alter table public.portal_exam_attendance enable row level security;
revoke all on public.portal_exam_hall, public.portal_exam_attendance from public, anon, authenticated;
grant all on public.portal_exam_hall, public.portal_exam_attendance to service_role;
comment on table public.portal_exam_hall is 'How an exam is run in the hall. Read and changed only through portal_exam_hall() and portal_exam_hall_set().';
comment on table public.portal_exam_attendance is 'Who is in the hall. This list does not change marks: a result is recorded as absent under Submissions.';
alter table public.portal_exam_attempts
  add column if not exists device_hash text,
  add column if not exists device_changes integer not null default 0,
  add column if not exists device_changed_at timestamptz,
  add column if not exists device_seen_at timestamptz;

-- ---------- 2. may this candidate start or continue here? ----------
create function public.portal_exam_hall_check(p_exam uuid, p_candidate uuid, p_code text, p_device text)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare h public.portal_exam_hall%rowtype;
begin
  select * into h from public.portal_exam_hall where exam_id = p_exam;
  if not found or not (h.code_required or h.checkin_required) then return; end if;
  -- Continuing on the computer they started on (a refresh, a power cut) needs nothing more.
  if p_device is not null and exists (select 1 from public.portal_exam_attempts where candidate_id = p_candidate and status = 'in_progress' and device_hash = p_device) then return; end if;
  if h.checkin_required and not exists (select 1 from public.portal_exam_attendance where candidate_id = p_candidate and status = 'present') then raise exception 'CHECKIN_REQUIRED'; end if;
  if h.code_required then
    if regexp_replace(coalesce(p_code, ''), '\D', '', 'g') = '' then raise exception 'CODE_REQUIRED'; end if;
    if regexp_replace(p_code, '\D', '', 'g') <> h.code then raise exception 'CODE_WRONG'; end if;
  end if;
end $$;
revoke all on function public.portal_exam_hall_check(uuid, uuid, text, text) from public, anon, authenticated;
-- Asked by the Exam Portal before the equipment check, so nobody sets up a camera only to be told the code is wrong.
create function public.portal_exam_hall_ready(p_email text, p_ref text, p_exam uuid, p_code text, p_device text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c uuid;
begin
  select id into c from public.portal_exam_candidates where exam_id = p_exam and email = lower(trim(p_email)) and lower(candidate_ref) = lower(trim(p_ref));
  if c is null then raise exception 'EXAM_NOT_ALLOWED'; end if;
  perform public.portal_exam_hall_check(p_exam, c, p_code, p_device); return true;
end $$;
revoke all on function public.portal_exam_hall_ready(text, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_hall_ready(text, text, uuid, text, text) to service_role;

-- Starting takes the code and the computer: the same function with two more inputs.
do $$
declare d text := replace(pg_get_functiondef('public.portal_exam_start(text,text,uuid,text,text,text)'::regprocedure), chr(13), ''); pair text[];
begin
  foreach pair slice 1 in array array[
    ['p_ip_hash text, p_user_agent text)', 'p_ip_hash text, p_user_agent text, p_code text default null, p_device text default null)'],
    ['  perform public.portal_exam_close_expired(p_exam);', '  perform public.portal_exam_close_expired(p_exam);' || chr(10) || '  perform public.portal_exam_hall_check(p_exam, c.id, p_code, p_device);'],
    ['ip_hash = coalesce(p_ip_hash, ip_hash),', 'ip_hash = coalesce(p_ip_hash, ip_hash), last_seen_at = now(), device_hash = coalesce(p_device, device_hash),' || chr(10)
      || '      device_changes = device_changes + case when device_hash is not null and p_device is not null and p_device <> device_hash then 1 else 0 end,' || chr(10)
      || '      device_changed_at = case when device_hash is not null and p_device is not null and p_device <> device_hash then now() else device_changed_at end,'],
    ['  returning * into a;', '  returning * into a;' || chr(10) || '  update public.portal_exam_attempts set device_hash = p_device, last_seen_at = now() where id = a.id;']
  ] loop
    if (length(d) - length(replace(d, pair[1], ''))) / length(pair[1]) <> 1 then raise exception 'portal_exam_start: expected one match for %', left(pair[1], 60); end if;
    d := replace(d, pair[1], pair[2]);
  end loop;
  drop function public.portal_exam_start(text, text, uuid, text, text, text);
  execute d;
end $$;
revoke all on function public.portal_exam_start(text, text, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_start(text, text, uuid, text, text, text, text, text) to service_role;
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', 'e.layout, e.late_minutes,',
  'e.layout, e.late_minutes, coalesce((select h.code_required from public.portal_exam_hall h where h.exam_id = e.id), false) code_required,
      coalesce((select h.checkin_required from public.portal_exam_hall h where h.exam_id = e.id), false) checkin_required, exists (select 1 from public.portal_exam_attendance t where t.candidate_id = c.id and t.status = ''present'') checked_in,');

-- ---------- 3. running the hall (staff who manage the exam) ----------
create function public.portal_exam_hall(p_exam uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception using errcode = '42501', message = 'You can only open the hall of exams you manage.'; end if;
  perform public.portal_exam_close_expired(p_exam);
  return (select jsonb_build_object('server_now', now(), 'status', e.status, 'opens_at', e.opens_at, 'closes_at', e.closes_at,
    'code_required', coalesce(h.code_required, false), 'code', h.code, 'code_at', h.code_at, 'checkin_required', coalesce(h.checkin_required, false),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.full_name, 'ref', c.candidate_ref, 'email', c.email,
        'attendance', t.status, 'seat', t.seat, 'marked_by', t.marked_by_name, 'marked_at', t.marked_at,
        'attempt', a.id, 'attempt_no', a.attempt_no, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'submitted_at', a.submitted_at, 'auto_submitted', a.auto_submitted,
        'state', case when a.id is null then case when t.status = 'absent' then 'absent' else 'waiting' end when a.status <> 'in_progress' then 'finished'
          when greatest(a.last_seen_at, a.last_saved_at, a.started_at) < now() - interval '150 seconds' then 'offline' else 'writing' end,
        'last_seen_at', greatest(a.last_seen_at, a.last_saved_at, a.started_at),
        'answered', (select count(*) from jsonb_array_elements_text(a.question_order) q where public.portal_exam_answered(a.answers->q)), 'questions', jsonb_array_length(a.question_order),
        'warnings', a.proctor_warnings, 'device_changes', a.device_changes, 'device_changed_at', a.device_changed_at,
        'device_alert', coalesce(a.device_changes > 0 and (a.device_seen_at is null or a.device_seen_at < a.device_changed_at), false)) order by c.full_name, c.id)
      from public.portal_exam_candidates c left join public.portal_exam_attendance t on t.candidate_id = c.id
      left join lateral (select * from public.portal_exam_attempts x where x.candidate_id = c.id order by x.attempt_no desc limit 1) a on true
      where c.exam_id = p_exam), '[]'::jsonb))
    from public.portal_exams e left join public.portal_exam_hall h on h.exam_id = e.id where e.id = p_exam);
end $$;
create function public.portal_exam_hall_set(p_exam uuid, p_code_required boolean, p_checkin_required boolean, p_new_code boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare h public.portal_exam_hall%rowtype; who text;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception using errcode = '42501', message = 'You can only run exams you manage.'; end if;
  if (select exam_mode from public.portal_exams where id = p_exam) <> 'online' then raise exception using errcode = '22023', message = 'A start code is only for online exams.'; end if;
  insert into public.portal_exam_hall(exam_id) values (p_exam) on conflict do nothing;
  select * into h from public.portal_exam_hall where exam_id = p_exam for update;
  if coalesce(p_new_code, false) or (coalesce(p_code_required, false) and h.code is null) then
    h.code := lpad(((('x' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 7))::bit(28)::int) % 1000000)::text, 6, '0'); h.code_at := now();
  end if;
  update public.portal_exam_hall set code_required = coalesce(p_code_required, false), checkin_required = coalesce(p_checkin_required, false), code = h.code, code_at = h.code_at,
    updated_by = auth.uid(), updated_at = now() where exam_id = p_exam returning * into h;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_hall_set', p_exam::text,
    format('start code %s, check-in %s%s', case when h.code_required then 'on' else 'off' end, case when h.checkin_required then 'on' else 'off' end, case when coalesce(p_new_code, false) then ', new code' else '' end));
  return jsonb_build_object('code_required', h.code_required, 'checkin_required', h.checkin_required, 'code', h.code, 'code_at', h.code_at);
end $$;
create function public.portal_exam_attend(p_exam uuid, p_candidates uuid[], p_status text, p_seat text default null)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer; who text;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception using errcode = '42501', message = 'You can only take attendance for exams you manage.'; end if;
  if p_status is not null and p_status not in ('present','absent') then raise exception using errcode = '22023', message = 'Choose Present or Absent.'; end if;
  if coalesce(cardinality(p_candidates), 0) not between 1 and 2000 then raise exception using errcode = '22023', message = 'Choose the candidates.'; end if;
  if p_status = 'absent' and exists (select 1 from public.portal_exam_attempts where exam_id = p_exam and candidate_id = any (p_candidates)) then
    raise exception using errcode = '22023', message = 'A candidate who has started the exam cannot be marked absent.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  if p_status is null then
    delete from public.portal_exam_attendance where exam_id = p_exam and candidate_id = any (p_candidates);
  else
    insert into public.portal_exam_attendance(candidate_id, exam_id, status, seat, marked_by, marked_by_name)
      select id, p_exam, p_status, nullif(trim(p_seat), ''), auth.uid(), coalesce(who, 'Staff') from public.portal_exam_candidates where exam_id = p_exam and id = any (p_candidates)
    on conflict (candidate_id) do update set status = excluded.status, seat = case when p_seat is null then portal_exam_attendance.seat else excluded.seat end, marked_by = excluded.marked_by, marked_by_name = excluded.marked_by_name, marked_at = now();
  end if;
  get diagnostics n = row_count;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_attendance', p_exam::text, format('%s candidate(s): %s', n, coalesce(p_status, 'cleared')));
  return n;
end $$;
-- The invigilator has seen the alert (for example, a computer broke down and the candidate was moved).
create function public.portal_exam_device_ok(p_attempt uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt;
  if not found or not public.portal_exam_can_manage(a.exam_id) then raise exception using errcode = '42501', message = 'You can only run exams you manage.'; end if;
  update public.portal_exam_attempts set device_seen_at = now() where id = p_attempt;
  insert into public.audit_log(actor, actor_name, action, target, note) select auth.uid(), coalesce((select full_name from public.staff where id = auth.uid()), 'Staff'), 'portal_exam_device_checked', p_attempt::text, 'second computer checked by the invigilator';
end $$;
revoke all on function public.portal_exam_hall(uuid), public.portal_exam_hall_set(uuid, boolean, boolean, boolean), public.portal_exam_attend(uuid, uuid[], text, text), public.portal_exam_device_ok(uuid) from public, anon;
grant execute on function public.portal_exam_hall(uuid), public.portal_exam_hall_set(uuid, boolean, boolean, boolean), public.portal_exam_attend(uuid, uuid[], text, text), public.portal_exam_device_ok(uuid) to authenticated, service_role;
