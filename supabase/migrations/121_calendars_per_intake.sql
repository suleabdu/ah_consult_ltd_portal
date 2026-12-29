-- V20.32: a calendar for each intake, several published together, and a rule that guides instead of blocking.
--   Planning is never stopped: calendars, periods and intakes can be created and changed at any time.
--   Academic work is checked against the calendar of its own intake (or a calendar for every intake).
--   The administrator and the Academic Coordinator can extend a period, or go on with a reason that is kept in the activity log.
--   The calendar is for signed-in students and the staff who work by it; the public website no longer reads it.

alter table public.academic_calendars add column if not exists intake_id uuid references public.intakes(id) on delete set null;
create index if not exists academic_calendars_intake_idx on public.academic_calendars(intake_id);
drop index if exists public.academic_calendars_one_published;
comment on column public.academic_calendars.intake_id is 'The intake this calendar is for. Empty: every intake.';
comment on column public.academic_calendars.enforce is 'No longer used. portal_rules.calendar_required is the one switch.';
update public.academic_calendars set enforce = false where enforce;

-- ---------- going on outside the calendar, for a short time and with a reason ----------
create table public.academic_calendar_overrides (
  id bigint generated always as identity primary key, staff_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 5 and 500), until timestamptz not null, created_at timestamptz not null default now());
create index academic_calendar_overrides_idx on public.academic_calendar_overrides(staff_id, until);
alter table public.academic_calendar_overrides enable row level security;
revoke all on public.academic_calendar_overrides from public, anon, authenticated;

create function public.academic_calendar_override(p_reason text, p_minutes int default 15) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t timestamptz;
begin
  if not public.has_role('administrator', 'academic') then raise exception using errcode = '42501', message = 'Only an administrator or the Academic Coordinator can work outside the calendar.'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception using errcode = '22023', message = 'Say why in a few words (at least 5 characters).'; end if;
  t := now() + make_interval(mins => least(greatest(coalesce(p_minutes, 15), 1), 120));
  insert into public.academic_calendar_overrides(staff_id, reason, until) values (auth.uid(), left(btrim(p_reason), 500), t);
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'academic_calendar_override', 'calendar', 'Until ' || to_char(t at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') || ': ' || left(btrim(p_reason), 500));
  return jsonb_build_object('until', t);
end $$;
revoke all on function public.academic_calendar_override(text, int) from public, anon;
grant execute on function public.academic_calendar_override(text, int) to authenticated;

-- ---------- which calendars speak for an intake ----------
-- Its own and the ones for every intake. An intake without a calendar of its own follows whatever is published.
create function public.academic_calendar_scope(p_intake uuid) returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select c.id from public.academic_calendars c where c.status = 'published' and (p_intake is null or c.intake_id is null or c.intake_id = p_intake
    or not exists (select 1 from public.academic_calendars x where x.status = 'published' and x.intake_id = p_intake)) $$;
create function public.academic_calendar_fits(p_kinds text[], p_from timestamptz, p_to timestamptz, p_intake uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.academic_calendar_periods p where p.calendar_id in (select public.academic_calendar_scope(p_intake)) and p.kind = any(p_kinds)
    and (p.intake_id is null or p_intake is null or p.intake_id = p_intake) and p_from >= p.starts_at and p_from < p.ends_at and (p_to is null or p_to <= p.ends_at)) $$;
revoke all on function public.academic_calendar_scope(uuid), public.academic_calendar_fits(text[], timestamptz, timestamptz, uuid) from public, anon, authenticated;

drop function public.academic_calendar_require(text[], text, timestamptz, timestamptz);
create function public.academic_calendar_require(p_kinds text[], p_what text, p_from timestamptz default now(), p_to timestamptz default null, p_intake uuid default null)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_detail text; v_none boolean;
begin
  if not coalesce((select calendar_required from public.portal_rules), true) or public.academic_calendar_fits(p_kinds, p_from, p_to, p_intake) then return; end if;
  if auth.uid() is not null and exists (select 1 from public.academic_calendar_overrides where staff_id = auth.uid() and until > now()) and public.has_role('administrator', 'academic') then return; end if;
  v_none := not exists (select 1 from public.academic_calendars where status = 'published');
  v_detail := jsonb_build_object('kinds', p_kinds, 'period', public.academic_calendar_label(p_kinds), 'what', p_what, 'from', p_from, 'to', p_to, 'intake', p_intake, 'none', v_none)::text;
  if v_none then
    raise exception using errcode = 'P0001', hint = 'calendar', detail = v_detail, message = format('No academic calendar is published yet, so %s cannot go ahead. The Academic Coordinator or an administrator publishes it on the Academic calendar page.', p_what);
  end if;
  raise exception using errcode = 'P0001', hint = 'calendar', detail = v_detail, message = format('The academic calendar has no %s period on %s%s, so %s cannot go ahead yet. Choose a date inside that period, or ask the Academic Coordinator to extend it.',
    public.academic_calendar_label(p_kinds), to_char(p_from at time zone 'Africa/Lagos', 'DD Mon YYYY'), case when p_to is not null then ' to ' || to_char(p_to at time zone 'Africa/Lagos', 'DD Mon YYYY') else '' end, p_what);
end $$;
revoke all on function public.academic_calendar_require(text[], text, timestamptz, timestamptz, uuid) from public, anon, authenticated;

create or replace function public.academic_calendar_guard_exam() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status <> 'published' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'published' and new.opens_at is not distinct from old.opens_at and new.closes_at is not distinct from old.closes_at then return new; end if;
  perform public.academic_calendar_require(array['exams', 'ca'], 'this exam', coalesce(new.opens_at, now()), new.closes_at, new.intake_id);
  return new;
end $$;
create or replace function public.academic_calendar_guard_lecture() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.held_at is not distinct from old.held_at or new.held_at is null) then return new; end if;
  perform public.academic_calendar_require(array['teaching', 'ca', 'orientation'], 'this lecture', coalesce(new.held_at, now()), null, new.intake_id);
  return new;
end $$;
create or replace function public.academic_calendar_guard_assignment() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.due_at is not distinct from old.due_at then return new; end if;
  perform public.academic_calendar_require(array['teaching', 'ca'], 'this assignment', coalesce(new.due_at, now()), null, new.intake_id);
  return new;
end $$;
create or replace function public.academic_calendar_guard_marks() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_intake uuid;
begin
  if tg_table_name = 'submissions' then
    if new.marks is distinct from old.marks then perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking', now(), null, (select intake_id from public.assignments where id = new.assignment_id)); end if;
    return new;
  end if;
  -- New grading rules convert marks by themselves; that is not marking.
  if coalesce(current_setting('ahct.grading_change', true), '') = 'on' then return new; end if;
  select intake_id into v_intake from public.applications where id = new.application_id;
  if tg_op = 'INSERT' then
    if num_nonnulls(new.attendance, new.ca, new.exams) > 0 then perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking', now(), null, v_intake); end if;
    return new;
  end if;
  if (new.attendance, new.ca, new.exams, new.exam_obj, new.exam_prac) is distinct from (old.attendance, old.ca, old.exams, old.exam_obj, old.exam_prac) then
    perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking', now(), null, v_intake); end if;
  if new.approved_at is not null and old.approved_at is null and new.published_at is null then perform public.academic_calendar_require(array['exams', 'results'], 'approving results', now(), null, v_intake); end if;
  if new.published_at is not null and old.published_at is null then perform public.academic_calendar_require(array['results'], 'publishing results', now(), null, v_intake); end if;
  return new;
end $$;
-- An exam with its own opening and closing times was checked when it was published; candidates are not checked again.
create or replace function public.academic_calendar_guard_attempt() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype;
begin
  select * into e from public.portal_exams where id = new.exam_id;
  if new.status = 'in_progress' then
    if e.opens_at is null or e.closes_at is null then perform public.academic_calendar_require(array['exams', 'ca'], 'this exam', now(), null, e.intake_id); end if;
  else perform public.academic_calendar_require(array['ca', 'exams', 'results'], 'marking this exam', now(), null, e.intake_id); end if;
  return new;
end $$;
drop function public.academic_calendar_covers(text[], timestamptz, timestamptz);

-- ---------- planning is never stopped ----------
-- A period outside its calendar's dates stretches the calendar.
create or replace function public.academic_periods_check() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.academic_calendars set starts_on = least(starts_on, (new.starts_at at time zone 'Africa/Lagos')::date),
    ends_on = greatest(ends_on, ((new.ends_at - interval '1 second') at time zone 'Africa/Lagos')::date), updated_at = now() where id = new.calendar_id;
  return new;
end $$;

-- An intake keeps its own admissions period: a new one starts a draft calendar, and new dates move the period.
create or replace function public.academic_calendar_guard_intake() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c uuid;
begin
  if new.opens_at is null or new.closes_at is null or new.closes_at <= new.opens_at then return null; end if;
  if tg_op = 'UPDATE' then
    if (new.opens_at, new.closes_at) is distinct from (old.opens_at, old.closes_at) then
      update public.academic_calendar_periods set starts_at = new.opens_at, ends_at = new.closes_at where intake_id = new.id and kind = 'admissions'; end if;
    return null;
  end if;
  insert into public.academic_calendars(title, session_label, starts_on, ends_on, intake_id)
    values (left('Academic calendar: ' || new.label, 160), left(case when length(btrim(new.label)) < 2 then 'Intake ' || new.label else new.label end, 40), (new.opens_at at time zone 'Africa/Lagos')::date, greatest((new.closes_at at time zone 'Africa/Lagos')::date + 60, (new.opens_at at time zone 'Africa/Lagos')::date + 90), new.id) returning id into c;
  insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at, intake_id) values (c, 'admissions', 'Admissions', new.opens_at, new.closes_at, new.id);
  return null;
end $$;
do $$ declare t text; begin
  for t in select tgname from pg_trigger where tgrelid = 'public.intakes'::regclass and tgfoid = 'public.academic_calendar_guard_intake()'::regprocedure loop execute format('drop trigger %I on public.intakes', t); end loop; end $$;
create trigger academic_calendar_follow_intake after insert or update of opens_at, closes_at on public.intakes for each row execute function public.academic_calendar_guard_intake();
create function public.academic_calendar_drop_draft() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin delete from public.academic_calendars where intake_id = old.id and status = 'draft'; return old; end $$;
revoke all on function public.academic_calendar_drop_draft() from public, anon, authenticated;
create trigger academic_calendar_drop_draft before delete on public.intakes for each row execute function public.academic_calendar_drop_draft();

-- Name, dates and intake of a calendar. With "move", every period moves by as many days as the start date.
create function public.academic_calendar_save(p_id uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.academic_calendars; was date; a date := (p_data->>'starts_on')::date; b date := (p_data->>'ends_on')::date; n int;
begin
  if not public.has_role('administrator', 'academic') then raise exception using errcode = '42501', message = 'Only an administrator or the Academic Coordinator can change the calendar.'; end if;
  if a is null or b is null or b <= a then raise exception using errcode = '22023', message = 'The end date must be after the start date.'; end if;
  if length(btrim(coalesce(p_data->>'session_label', ''))) not between 2 and 40 or length(btrim(coalesce(p_data->>'title', ''))) not between 2 and 160 then raise exception using errcode = '22023', message = 'Enter a session (up to 40 characters) and a title.'; end if;
  if p_id is null then
    insert into public.academic_calendars(session_label, title, starts_on, ends_on, intake_id, notes)
      values (btrim(p_data->>'session_label'), btrim(p_data->>'title'), a, b, nullif(p_data->>'intake_id', '')::uuid, nullif(btrim(coalesce(p_data->>'notes', '')), '')) returning * into c;
  else
    select starts_on into was from public.academic_calendars where id = p_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'This calendar no longer exists.'; end if;
    update public.academic_calendars set session_label = btrim(p_data->>'session_label'), title = btrim(p_data->>'title'), starts_on = a, ends_on = b, intake_id = nullif(p_data->>'intake_id', '')::uuid, notes = nullif(btrim(coalesce(p_data->>'notes', '')), '') where id = p_id;
    if coalesce((p_data->>'move')::boolean, false) and a <> was then
      update public.academic_calendar_periods set starts_at = starts_at + make_interval(days => a - was), ends_at = ends_at + make_interval(days => a - was) where calendar_id = p_id; end if;
    select * into c from public.academic_calendars where id = p_id;
  end if;
  select count(*) into n from public.academic_calendar_periods where calendar_id = c.id and ((starts_at at time zone 'Africa/Lagos')::date < c.starts_on or ((ends_at - interval '1 second') at time zone 'Africa/Lagos')::date > c.ends_on);
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'academic_calendar_saved', c.id::text, c.session_label || ': ' || c.starts_on || ' to ' || c.ends_on);
  return to_jsonb(c) || jsonb_build_object('outside', n);
end $$;
revoke all on function public.academic_calendar_save(uuid, jsonb) from public, anon;
grant execute on function public.academic_calendar_save(uuid, jsonb) to authenticated;

-- Publishing replaces only an earlier calendar for the same intake.
create or replace function public.academic_calendar_set_status(p_id uuid, p_status text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.academic_calendars;
begin
  if not public.has_role('administrator', 'academic') then raise exception 'Only the administrator or an academic coordinator can publish the academic calendar.'; end if;
  if p_status not in ('draft', 'published', 'archived') then raise exception 'Unknown calendar status'; end if;
  select * into c from public.academic_calendars where id = p_id for update;
  if not found then raise exception 'Calendar not found'; end if;
  if p_status = 'published' and not exists (select 1 from public.academic_calendar_periods where calendar_id = p_id) then raise exception 'Add at least one period before publishing.'; end if;
  perform set_config('ahct.calendar_publish', 'on', true);
  if p_status = 'published' then
    update public.academic_calendars set status = 'archived' where status = 'published' and id <> p_id and intake_id = c.intake_id;
    update public.academic_calendars set status = 'published', published_at = now(), published_by_name = (select full_name from public.staff where id = auth.uid()) where id = p_id;
  else update public.academic_calendars set status = p_status where id = p_id; end if;
  perform set_config('ahct.calendar_publish', 'off', true);
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'academic_calendar_' || p_status, p_id::text, c.session_label || ' · ' || c.title);
  return jsonb_build_object('id', p_id, 'status', p_status);
end $$;

-- "Extend this period": the nearest matching period is stretched to cover the date; without one, it is added.
create function public.academic_calendar_extend(p_kinds text[], p_from timestamptz, p_to timestamptz default null, p_intake uuid default null) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.academic_calendar_periods; c uuid; a timestamptz; b timestamptz; k text;
begin
  if not public.has_role('administrator', 'academic') then raise exception using errcode = '42501', message = 'Only an administrator or the Academic Coordinator can extend the calendar.'; end if;
  if p_from is null or coalesce(cardinality(p_kinds), 0) = 0 or not p_kinds <@ array['orientation','teaching','ca','exams','results'] or (p_to is not null and p_to < p_from) or abs(extract(epoch from coalesce(p_to, p_from) - now())) > 2 * 366 * 86400 then
    raise exception using errcode = '22023', message = 'These dates cannot be added to the calendar.'; end if;
  a := date_trunc('day', p_from at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
  -- Work done today gets a week; a planned date gets its own day.
  b := (date_trunc('day', coalesce(p_to, p_from) at time zone 'Africa/Lagos') + case when p_to is null and p_from <= now() + interval '1 minute' then interval '8 days' else interval '1 day' end) at time zone 'Africa/Lagos';
  select x.* into p from public.academic_calendar_periods x where x.calendar_id in (select public.academic_calendar_scope(p_intake)) and x.kind = any(p_kinds) and (x.intake_id is null or p_intake is null or x.intake_id = p_intake)
    order by greatest(extract(epoch from x.starts_at - p_from), extract(epoch from p_from - x.ends_at), 0), array_position(p_kinds, x.kind) limit 1 for update;
  if found then
    update public.academic_calendar_periods set starts_at = least(starts_at, a), ends_at = greatest(ends_at, b) where id = p.id returning * into p;
  else
    select y.id into c from public.academic_calendars y where y.id in (select public.academic_calendar_scope(p_intake)) order by (y.intake_id = p_intake) desc nulls last, y.starts_on desc limit 1;
    if c is null then raise exception using errcode = 'P0001', message = 'Publish an academic calendar first.'; end if;
    k := case when 'teaching' = any(p_kinds) then 'teaching' else p_kinds[1] end;
    insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values (c, k, case k when 'ca' then 'Tests (continuous assessment)' when 'exams' then 'Examinations' else initcap(k) end, a, b) returning * into p;
  end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'academic_calendar_extended', p.calendar_id::text, p.title || ': ' || to_char(p.starts_at at time zone 'Africa/Lagos', 'DD Mon YYYY') || ' to ' || to_char((p.ends_at - interval '1 second') at time zone 'Africa/Lagos', 'DD Mon YYYY'));
  return jsonb_build_object('title', p.title, 'starts_at', p.starts_at, 'ends_at', p.ends_at);
end $$;
revoke all on function public.academic_calendar_extend(text[], timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.academic_calendar_extend(text[], timestamptz, timestamptz, uuid) to authenticated;

-- What is planned but falls outside the calendar, with what the Extend button needs.
create or replace function public.academic_calendar_conflicts() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator', 'academic', 'registrar', 'exam_officer') then raise exception using errcode = '42501', message = 'Your role cannot check the calendar.'; end if;
  if not exists (select 1 from public.academic_calendars where status = 'published') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.at) from (select * from (
      select 'Lecture' as kind, l.title, l.course_code as course, l.held_at as at, null::timestamptz as until, l.intake_id as intake, array['teaching', 'ca', 'orientation'] as kinds from public.lectures l where l.held_at > now()
      union all select 'Assignment', s.title, s.course_code, s.due_at, null, s.intake_id, array['teaching', 'ca'] from public.assignments s where s.due_at > now()
      union all select 'Exam', e.title, e.course_code, coalesce(e.opens_at, now()), e.closes_at, e.intake_id, array['exams', 'ca'] from public.portal_exams e where e.status = 'published' and coalesce(e.closes_at, 'infinity') > now()
    ) z where not public.academic_calendar_fits(z.kinds, z.at, z.until, z.intake) order by at limit 100) q), '[]'::jsonb);
end $$;

-- ---------- who sees it ----------
drop policy if exists academic_calendars_read on public.academic_calendars;
create policy academic_calendars_read on public.academic_calendars for select to authenticated using (public.has_role('administrator','registrar','academic','exam_officer','tutor'));
drop policy if exists academic_periods_read on public.academic_calendar_periods;
create policy academic_periods_read on public.academic_calendar_periods for select to authenticated using (public.has_role('administrator','registrar','academic','exam_officer','tutor'));

create or replace function public.academic_calendar_published() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_staff boolean := public.has_role('administrator', 'registrar', 'academic', 'exam_officer', 'tutor'); v_intake uuid; v_all jsonb; v_today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if not v_staff then
    -- Students follow the calendar of their own intake. Anyone else has no calendar here.
    select a.intake_id into v_intake from public.applications a where a.user_id = auth.uid() and a.admission_decision = 'approved' order by a.created_at desc limit 1;
    if v_intake is null then return jsonb_build_object('server_now', now(), 'required', false, 'calendar', null, 'periods', '[]'::jsonb, 'calendars', '[]'::jsonb); end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('calendar', jsonb_build_object('id', c.id, 'title', c.title, 'session_label', c.session_label, 'starts_on', c.starts_on, 'ends_on', c.ends_on, 'intake', i.label, 'published_at', c.published_at),
      'periods', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'title', p.title, 'starts_at', p.starts_at, 'ends_at', p.ends_at, 'intake', pi.label, 'notes', p.notes) order by p.starts_at, p.ends_at)
        from public.academic_calendar_periods p left join public.intakes pi on pi.id = p.intake_id where p.calendar_id = c.id and (v_staff or (p.is_public and (p.intake_id is null or p.intake_id = v_intake)))), '[]'::jsonb))
      order by (v_today between c.starts_on and c.ends_on) desc, (c.starts_on > v_today) desc, (v_intake is not null and c.intake_id = v_intake) desc nulls last, abs(c.starts_on - v_today)), '[]'::jsonb)
    into v_all from public.academic_calendars c left join public.intakes i on i.id = c.intake_id
    where c.id in (select public.academic_calendar_scope(v_intake)) and c.ends_on > v_today - 90;
  return jsonb_build_object('server_now', now(), 'required', coalesce((select calendar_required from public.portal_rules), true), 'calendar', v_all->0->'calendar', 'periods', coalesce(v_all->0->'periods', '[]'::jsonb), 'calendars', v_all);
end $$;
revoke all on function public.academic_calendar_published() from public, anon;
grant execute on function public.academic_calendar_published() to authenticated;
