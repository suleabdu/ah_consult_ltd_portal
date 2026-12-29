-- V20.31: academic work follows the published academic calendar (portal_rules.calendar_required, on by default).
--   Lectures: teaching, test or orientation periods.      Assignments: due inside teaching or test periods.
--   Tests and exams: test or exam periods.                Marks: from teaching until results.
--   Approving results: exam or results periods.           Publishing results: the results period.
--   New intakes: the admissions period.
-- What already exists is not changed: an intake that is open stays open until its own closing date.

create function public.academic_calendar_label(p_kinds text[]) returns text language sql immutable set search_path = public, pg_temp as $$
  select string_agg(x, ' or ') from (select case k when 'ca' then 'test (CA)' when 'exams' then 'exam' else k end x from unnest(p_kinds) with ordinality t(k, n) order by n) q $$;

create or replace function public.academic_calendar_covers(p_kinds text[], p_from timestamptz, p_to timestamptz)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (not coalesce((select calendar_required from public.portal_rules), true) and not exists (select 1 from public.academic_calendars where status = 'published' and enforce))
      or exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id
                 where c.status = 'published' and p.kind = any(p_kinds)
                   and p_from >= p.starts_at and p_from < p.ends_at and (p_to is null or p_to <= p.ends_at))
$$;

-- Stops with one clear sentence: which period is missing, and who can put it right.
create function public.academic_calendar_require(p_kinds text[], p_what text, p_from timestamptz default now(), p_to timestamptz default null)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.academic_calendar_covers(p_kinds, p_from, p_to) then return; end if;
  if not exists (select 1 from public.academic_calendars where status = 'published') then
    raise exception using errcode = 'P0001', hint = 'calendar', message = format('No academic calendar is published yet, so %s cannot go ahead. The Academic Coordinator or an administrator publishes it on the Academic calendar page.', p_what);
  end if;
  raise exception using errcode = 'P0001', hint = 'calendar', message = format('The published academic calendar has no %s period on %s%s, so %s cannot go ahead. Choose a date inside that period, or ask the Academic Coordinator to update the calendar.',
    public.academic_calendar_label(p_kinds), to_char(p_from at time zone 'Africa/Lagos', 'DD Mon YYYY'), case when p_to is not null then ' to ' || to_char(p_to at time zone 'Africa/Lagos', 'DD Mon YYYY') else '' end, p_what);
end $$;
revoke all on function public.academic_calendar_require(text[], text, timestamptz, timestamptz), public.academic_calendar_label(text[]) from public, anon, authenticated;

create or replace function public.academic_calendar_guard_exam() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status <> 'published' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'published' and new.opens_at is not distinct from old.opens_at and new.closes_at is not distinct from old.closes_at then return new; end if;
  perform public.academic_calendar_require(array['exams', 'ca'], 'this exam', coalesce(new.opens_at, now()), new.closes_at);
  return new;
end $$;
create or replace function public.academic_calendar_guard_lecture() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.held_at is not distinct from old.held_at then return new; end if;
  if new.held_at is null and tg_op = 'UPDATE' then return new; end if;
  perform public.academic_calendar_require(array['teaching', 'ca', 'orientation'], 'this lecture', coalesce(new.held_at, now()));
  return new;
end $$;
create or replace function public.academic_calendar_guard_intake() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.opens_at is null then return new; end if;
  if tg_op = 'UPDATE' and new.opens_at is not distinct from old.opens_at and new.closes_at is not distinct from old.closes_at then return new; end if;
  -- Closing an intake early is always allowed.
  if tg_op = 'UPDATE' and new.opens_at is not distinct from old.opens_at and new.closes_at < coalesce(old.closes_at, 'infinity') then return new; end if;
  perform public.academic_calendar_require(array['admissions'], 'this intake', new.opens_at, new.closes_at);
  return new;
end $$;

create function public.academic_calendar_guard_assignment() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.due_at is not distinct from old.due_at then return new; end if;
  perform public.academic_calendar_require(array['teaching', 'ca'], 'this assignment', coalesce(new.due_at, now()));
  return new;
end $$;
create trigger academic_calendar_guard_assignment before insert or update of due_at on public.assignments for each row execute function public.academic_calendar_guard_assignment();

create function public.academic_calendar_guard_marks() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'submissions' then
    if new.marks is distinct from old.marks then perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking'); end if;
    return new;
  end if;
  -- New grading rules convert marks by themselves; that is not marking.
  if coalesce(current_setting('ahct.grading_change', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if num_nonnulls(new.attendance, new.ca, new.exams) > 0 then perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking'); end if;
    return new;
  end if;
  if (new.attendance, new.ca, new.exams, new.exam_obj, new.exam_prac) is distinct from (old.attendance, old.ca, old.exams, old.exam_obj, old.exam_prac) then
    perform public.academic_calendar_require(array['teaching', 'ca', 'exams', 'results'], 'marking'); end if;
  if new.approved_at is not null and old.approved_at is null and new.published_at is null then perform public.academic_calendar_require(array['exams', 'results'], 'approving results'); end if;
  if new.published_at is not null and old.published_at is null then perform public.academic_calendar_require(array['results'], 'publishing results'); end if;
  return new;
end $$;
create trigger academic_calendar_guard_marks before insert or update on public.exam_results for each row execute function public.academic_calendar_guard_marks();
create trigger academic_calendar_guard_marks before update of marks on public.submissions for each row execute function public.academic_calendar_guard_marks();

create function public.academic_calendar_guard_attempt() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'in_progress' then perform public.academic_calendar_require(array['exams', 'ca'], 'this exam');
  else perform public.academic_calendar_require(array['ca', 'exams', 'results'], 'marking this exam'); end if;
  return new;
end $$;
create trigger academic_calendar_guard_attempt before insert on public.portal_exam_attempts for each row execute function public.academic_calendar_guard_attempt();
revoke all on function public.academic_calendar_guard_assignment(), public.academic_calendar_guard_marks(), public.academic_calendar_guard_attempt() from public, anon, authenticated;

-- What is already planned but does not fit the published calendar, so it can be moved.
create function public.academic_calendar_conflicts() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator', 'academic', 'registrar', 'exam_officer') then raise exception using errcode = '42501', message = 'Your role cannot check the calendar.'; end if;
  if not exists (select 1 from public.academic_calendars where status = 'published') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.at) from (
    select * from (
      select 'Lecture' as kind, l.title, l.course_code as course, l.held_at as at, null::timestamptz as until from public.lectures l where l.held_at > now() and not exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id and c.status = 'published' where p.kind in ('teaching', 'ca', 'orientation') and l.held_at >= p.starts_at and l.held_at < p.ends_at)
      union all select 'Assignment', s.title, s.course_code, s.due_at, null from public.assignments s where s.due_at > now() and not exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id and c.status = 'published' where p.kind in ('teaching', 'ca') and s.due_at >= p.starts_at and s.due_at < p.ends_at)
      union all select 'Exam', e.title, e.course_code, coalesce(e.opens_at, now()), e.closes_at from public.portal_exams e where e.status = 'published' and coalesce(e.closes_at, 'infinity') > now() and not exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id and c.status = 'published' where p.kind in ('exams', 'ca') and coalesce(e.opens_at, now()) >= p.starts_at and coalesce(e.opens_at, now()) < p.ends_at and (e.closes_at is null or e.closes_at <= p.ends_at))
      union all select 'Intake', i.label, null, i.opens_at, i.closes_at from public.intakes i where i.is_active and i.archived_at is null and coalesce(i.closes_at, 'infinity') > now() and i.opens_at is not null and not exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id and c.status = 'published' where p.kind = 'admissions' and i.opens_at >= p.starts_at and i.opens_at < p.ends_at and (i.closes_at is null or i.closes_at <= p.ends_at))
    ) z order by at limit 100) q), '[]'::jsonb);
end $$;
revoke all on function public.academic_calendar_conflicts() from public, anon;
grant execute on function public.academic_calendar_conflicts() to authenticated;

-- Every page is told whether academic work needs a calendar.
do $$ declare d text := replace(pg_get_functiondef('public.academic_calendar_published()'::regprocedure), chr(13), ''); begin
  if position($q$'server_now', now(),$q$ in d) = 0 then raise exception 'academic_calendar_published has changed'; end if;
  execute replace(d, $q$'server_now', now(),$q$, $q$'server_now', now(), 'required', coalesce((select calendar_required from public.portal_rules), true),$q$);
end $$;
