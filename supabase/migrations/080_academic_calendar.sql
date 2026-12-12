-- 080_academic_calendar.sql
-- Academic calendar: the super administrator or an academic coordinator drafts a calendar of
-- dated periods (admissions, registration, teaching, continuous assessment, exams, results,
-- breaks), then publishes it. Exactly one calendar is published at a time. Every dashboard and
-- the public Student Hub read the published calendar to show the current period and what it
-- requires. When the published calendar is set to "enforce", exam windows, lectures and intake
-- windows must fall inside a matching period.

create table if not exists public.academic_calendars (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 160),
  session_label text not null check (length(btrim(session_label)) between 2 and 40),
  starts_on date not null,
  ends_on date not null,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  enforce boolean not null default false,
  notes text check (notes is null or length(notes) <= 4000),
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text,
  published_at timestamptz,
  published_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
create unique index if not exists academic_calendars_one_published on public.academic_calendars ((true)) where status = 'published';

create table if not exists public.academic_calendar_periods (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.academic_calendars(id) on delete cascade,
  kind text not null check (kind in ('orientation','admissions','registration','teaching','ca','exams','results','break','holiday','event')),
  title text not null check (length(btrim(title)) between 2 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  intake_id uuid references public.intakes(id) on delete set null,
  notes text check (notes is null or length(notes) <= 2000),
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists academic_calendar_periods_cal_idx on public.academic_calendar_periods (calendar_id, starts_at);
create index if not exists academic_calendar_periods_kind_idx on public.academic_calendar_periods (kind, starts_at, ends_at);

alter table public.academic_calendars enable row level security;
alter table public.academic_calendar_periods enable row level security;

-- Staff read every calendar (drafts included); only the super administrator and academic
-- coordinators change them. Publishing goes through academic_calendar_set_status().
drop policy if exists academic_calendars_read on public.academic_calendars;
create policy academic_calendars_read on public.academic_calendars for select to authenticated
  using (public.has_role('administrator','registrar','finance','academic','operations','tutor','viewer','hr'));
drop policy if exists academic_calendars_write on public.academic_calendars;
create policy academic_calendars_write on public.academic_calendars for insert to authenticated
  with check (public.has_role('administrator','academic') and status = 'draft');
drop policy if exists academic_calendars_update on public.academic_calendars;
create policy academic_calendars_update on public.academic_calendars for update to authenticated
  using (public.has_role('administrator','academic')) with check (public.has_role('administrator','academic'));
drop policy if exists academic_calendars_delete on public.academic_calendars;
create policy academic_calendars_delete on public.academic_calendars for delete to authenticated
  using (public.has_role('administrator','academic') and status <> 'published');

drop policy if exists academic_periods_read on public.academic_calendar_periods;
create policy academic_periods_read on public.academic_calendar_periods for select to authenticated
  using (public.has_role('administrator','registrar','finance','academic','operations','tutor','viewer','hr'));
drop policy if exists academic_periods_write on public.academic_calendar_periods;
create policy academic_periods_write on public.academic_calendar_periods for all to authenticated
  using (public.has_role('administrator','academic')) with check (public.has_role('administrator','academic'));

grant select, insert, update, delete on public.academic_calendars, public.academic_calendar_periods to authenticated;

-- Stamp authorship and keep status changes inside the publish function.
create or replace function public.academic_calendars_stamp()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_by_name := (select full_name from public.staff where id = auth.uid());
    new.status := 'draft'; new.published_at := null; new.published_by_name := null;
  elsif new.status is distinct from old.status and coalesce(current_setting('ahct.calendar_publish', true), '') <> 'on' then
    raise exception 'Use Publish or Archive to change a calendar''s status.';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.academic_calendars_stamp() from public, anon, authenticated;
drop trigger if exists academic_calendars_stamp on public.academic_calendars;
create trigger academic_calendars_stamp before insert or update on public.academic_calendars
  for each row execute function public.academic_calendars_stamp();

-- Periods must sit inside their calendar's dates.
create or replace function public.academic_periods_check()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.academic_calendars;
begin
  select * into c from public.academic_calendars where id = new.calendar_id;
  if new.starts_at < c.starts_on::timestamptz - interval '1 day' or new.ends_at > (c.ends_on + 1)::timestamptz + interval '1 day' then
    raise exception 'The period "%" falls outside the calendar dates (% to %).', new.title, c.starts_on, c.ends_on;
  end if;
  update public.academic_calendars set updated_at = now() where id = new.calendar_id;
  return new;
end $$;
revoke all on function public.academic_periods_check() from public, anon, authenticated;
drop trigger if exists academic_periods_check on public.academic_calendar_periods;
create trigger academic_periods_check before insert or update on public.academic_calendar_periods
  for each row execute function public.academic_periods_check();

-- Publish, archive or return to draft. Publishing archives the previously published calendar
-- in the same transaction, so there is never more than one live calendar.
create or replace function public.academic_calendar_set_status(p_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.academic_calendars; n int;
begin
  if not public.has_role('administrator','academic') then raise exception 'Only the administrator or an academic coordinator can publish the academic calendar.'; end if;
  if p_status not in ('draft','published','archived') then raise exception 'Unknown calendar status'; end if;
  select * into c from public.academic_calendars where id = p_id for update;
  if not found then raise exception 'Calendar not found'; end if;
  perform set_config('ahct.calendar_publish', 'on', true);
  if p_status = 'published' then
    select count(*) into n from public.academic_calendar_periods where calendar_id = p_id;
    if n = 0 then raise exception 'Add at least one period before publishing.'; end if;
    update public.academic_calendars set status = 'archived' where status = 'published' and id <> p_id;
    update public.academic_calendars set status = 'published', published_at = now(),
      published_by_name = (select full_name from public.staff where id = auth.uid()) where id = p_id;
  else
    update public.academic_calendars set status = p_status where id = p_id;
  end if;
  perform set_config('ahct.calendar_publish', 'off', true);
  insert into public.audit_log(actor, actor_name, action, target, note)
    values (auth.uid(), (select full_name from public.staff where id = auth.uid()), 'academic_calendar_' || p_status, p_id::text, c.session_label || ' · ' || c.title);
  return jsonb_build_object('id', p_id, 'status', p_status);
end $$;
revoke all on function public.academic_calendar_set_status(uuid, text) from public, anon;
grant execute on function public.academic_calendar_set_status(uuid, text) to authenticated;

-- The published calendar for everyone: the website and signed-out visitors see public
-- periods only; signed-in staff see every period.
create or replace function public.academic_calendar_published()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with c as (select * from public.academic_calendars where status = 'published' limit 1),
  staff_view as (select public.has_role('administrator','registrar','finance','academic','operations','tutor','viewer','hr') as ok)
  select jsonb_build_object(
    'server_now', now(),
    'calendar', (select jsonb_build_object('id', c.id, 'title', c.title, 'session_label', c.session_label, 'starts_on', c.starts_on,
                   'ends_on', c.ends_on, 'enforce', c.enforce, 'published_at', c.published_at) from c),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'title', p.title, 'starts_at', p.starts_at,
                   'ends_at', p.ends_at, 'intake', i.label, 'notes', p.notes) order by p.starts_at, p.ends_at)
                 from public.academic_calendar_periods p join c on c.id = p.calendar_id left join public.intakes i on i.id = p.intake_id
                 where p.is_public or (select ok from staff_view)), '[]'::jsonb))
$$;
revoke all on function public.academic_calendar_published() from public;
grant execute on function public.academic_calendar_published() to anon, authenticated, service_role;

-- ---------- enforcement (only when the published calendar has enforce = true) ----------
create or replace function public.academic_calendar_covers(p_kinds text[], p_from timestamptz, p_to timestamptz)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select not exists (select 1 from public.academic_calendars where status = 'published' and enforce)
      or exists (select 1 from public.academic_calendar_periods p join public.academic_calendars c on c.id = p.calendar_id
                 where c.status = 'published' and p.kind = any(p_kinds)
                   and p_from >= p.starts_at and p_from < p.ends_at and (p_to is null or p_to <= p.ends_at))
$$;
revoke all on function public.academic_calendar_covers(text[], timestamptz, timestamptz) from public, anon;
grant execute on function public.academic_calendar_covers(text[], timestamptz, timestamptz) to authenticated, service_role;

create or replace function public.academic_calendar_guard_exam()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare s timestamptz;
begin
  if new.status <> 'published' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'published' and new.opens_at is not distinct from old.opens_at and new.closes_at is not distinct from old.closes_at then return new; end if;
  s := coalesce(new.opens_at, now());
  if not public.academic_calendar_covers(array['exams','ca'], s, new.closes_at) then
    raise exception 'The published academic calendar has no exam or continuous assessment period covering % to %. Choose dates inside an exam or CA period, or ask the academic coordinator to update the calendar.',
      to_char(s at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI'), coalesce(to_char(new.closes_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI'), 'no closing time');
  end if;
  return new;
end $$;
revoke all on function public.academic_calendar_guard_exam() from public, anon, authenticated;
drop trigger if exists academic_calendar_guard_exam on public.portal_exams;
create trigger academic_calendar_guard_exam before insert or update on public.portal_exams
  for each row execute function public.academic_calendar_guard_exam();

create or replace function public.academic_calendar_guard_lecture()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.held_at is null then return new; end if;
  if tg_op = 'UPDATE' and new.held_at is not distinct from old.held_at then return new; end if;
  if not public.academic_calendar_covers(array['teaching','ca','orientation'], new.held_at, null) then
    raise exception 'The published academic calendar has no teaching period on %. Choose a date inside a teaching period.', to_char(new.held_at at time zone 'Africa/Lagos', 'DD Mon YYYY');
  end if;
  return new;
end $$;
revoke all on function public.academic_calendar_guard_lecture() from public, anon, authenticated;
drop trigger if exists academic_calendar_guard_lecture on public.lectures;
create trigger academic_calendar_guard_lecture before insert or update on public.lectures
  for each row execute function public.academic_calendar_guard_lecture();

create or replace function public.academic_calendar_guard_intake()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.opens_at is null then return new; end if;
  if tg_op = 'UPDATE' and new.opens_at is not distinct from old.opens_at and new.closes_at is not distinct from old.closes_at then return new; end if;
  if not public.academic_calendar_covers(array['admissions'], new.opens_at, new.closes_at) then
    raise exception 'The published academic calendar has no admissions period covering this intake''s application window. Set the window inside an admissions period.';
  end if;
  return new;
end $$;
revoke all on function public.academic_calendar_guard_intake() from public, anon, authenticated;
drop trigger if exists academic_calendar_guard_intake on public.intakes;
create trigger academic_calendar_guard_intake before insert or update on public.intakes
  for each row execute function public.academic_calendar_guard_intake();
