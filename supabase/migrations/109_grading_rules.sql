-- V20.20: the administrator sets the score limits (Attendance, CA, Exams) and the grades.
-- Every saved set of rules is kept. A result remembers the rules it was marked under, so changing the rules never
-- changes a published result. Results that are not published yet move to the new rules straight away.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

create table public.grading_schemes (
  id integer generated always as identity primary key,
  attendance_max integer not null check (attendance_max between 1 and 98),
  ca_max integer not null check (ca_max between 1 and 98),
  exams_max integer not null check (exams_max between 1 and 98),
  bands jsonb not null, -- highest first: [{"name":"Distinction","min":70,"pass":true}, ... {"name":"Fail","min":0,"pass":false}]
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint grading_schemes_total_100 check (attendance_max + ca_max + exams_max = 100)
);
comment on table public.grading_schemes is 'Score limits and grades. The newest row applies to new and unpublished results; older rows explain results published under them.';
alter table public.grading_schemes enable row level security;
revoke all on public.grading_schemes from public, anon, authenticated;
grant select on public.grading_schemes to service_role;
insert into public.grading_schemes(attendance_max, ca_max, exams_max, bands) values (40, 30, 30,
  '[{"name":"Distinction","min":70,"pass":true},{"name":"Credit","min":60,"pass":true},{"name":"Pass","min":50,"pass":true},{"name":"Fail","min":0,"pass":false}]');

create function public.grading_current() returns integer language sql stable security definer set search_path = public, pg_temp as $$ select max(id) from public.grading_schemes $$;
create function public.grading_band(p_scheme integer, p_total numeric) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select b->>'name' from public.grading_schemes s, jsonb_array_elements(s.bands) b where s.id = p_scheme and (b->>'min')::numeric <= p_total order by (b->>'min')::numeric desc limit 1 $$;
create function public.grading_json(p_scheme integer) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', id, 'attendance', attendance_max, 'ca', ca_max, 'exams', exams_max, 'bands', bands) from public.grading_schemes where id = p_scheme $$;

-- Each result keeps its rules; its grade is worked out by the trigger below instead of a fixed formula.
alter table public.exam_results add column scheme_id integer not null default 1 references public.grading_schemes(id);
alter table public.exam_results alter column scheme_id drop default;
create index exam_results_scheme_idx on public.exam_results(scheme_id);
alter table public.exam_results alter column band drop expression;
alter table public.exam_results drop constraint exam_results_attendance_check, drop constraint exam_results_ca_30_check, drop constraint exam_results_exams_30_check,
  add constraint exam_results_attendance_check check (attendance between 0 and 100), add constraint exam_results_ca_check_100 check (ca between 0 and 100), add constraint exam_results_exams_check_100 check (exams between 0 and 100);

create function public.exam_results_apply_grading() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.grading_schemes%rowtype; t integer; std constant text := 'attendance_ca_exams_40_30_30';
begin
  if tg_op = 'INSERT' then
    if new.scheme_id is null then new.scheme_id := case when new.grading_model = std then public.grading_current() else 1 end; end if;
  elsif new.grading_model is distinct from old.grading_model then new.scheme_id := case when new.grading_model = std then public.grading_current() else 1 end;
  elsif coalesce(current_setting('ahct.grading_change', true), '') <> 'on' then new.scheme_id := old.scheme_id; end if;
  select * into s from public.grading_schemes where id = new.scheme_id;
  if new.grading_model = std and (new.attendance > s.attendance_max or new.ca > s.ca_max or new.exams > s.exams_max) then
    raise exception using errcode = '22023', message = format('Scores must be Attendance 0-%s, CA 0-%s and Exams 0-%s.', s.attendance_max, s.ca_max, s.exams_max); end if;
  t := case new.grading_model when 'needs_review' then null when 'legacy_ca_exam_obj_prac' then coalesce(new.legacy_ca, new.ca, 0) + coalesce(new.exam_obj, 0) + coalesce(new.exam_prac, 0) else new.attendance + new.ca + new.exams end;
  new.band := public.grading_band(new.scheme_id, t);
  return new;
end $$;
create trigger a_exam_results_grading before insert or update on public.exam_results for each row execute function public.exam_results_apply_grading();

-- The rules one student's course uses: those of its unfinished or published result, else today's.
create function public.grading_for(p_application uuid, p_course text) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select scheme_id from public.exam_results where application_id = p_application and course_code = p_course and grading_model = 'attendance_ca_exams_40_30_30'), public.grading_current()) $$;
select pg_temp.patch('public.course_exam_mark(uuid,text)', 'round(avg(pct) * 30 / 100)', 'round(avg(pct) * (select exams_max from public.grading_schemes where id = public.grading_for(p_application, p_course)) / 100)');

-- Saving marks: the limits come from the rules. p_rules lets an open page say which rules it showed.
do $$ declare d text := replace(pg_get_functiondef('public.tutor_save_result(uuid,text,integer,integer,integer)'::regprocedure), chr(13), ''); was text; now_ text; begin
  foreach was in array array['p_exams integer)', 'portal int; mark int;', 'if p_attendance not between 0 and 40 or p_ca not between 0 and 30 or p_exams not between 0 and 30 then raise exception ''Scores must be Attendance 0-40, CA 0-30 and Exams 0-30.''; end if;'] loop
    if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'tutor_save_result: %', was; end if;
    now_ := case left(was, 7) when 'p_exams' then 'p_exams integer, p_rules integer default null)' when 'portal ' then 'portal int; mark int; g public.grading_schemes%rowtype;' else
      'select * into g from public.grading_schemes where id = public.grading_for(p_application, p_course);
  if p_rules is not null and p_rules <> g.id then raise exception ''The score limits have changed. Refresh the page and enter the marks again.''; end if;
  if p_attendance not between 0 and g.attendance_max or p_ca not between 0 and g.ca_max or p_exams not between 0 and g.exams_max then raise exception ''Scores must be Attendance 0-%, CA 0-% and Exams 0-%.'', g.attendance_max, g.ca_max, g.exams_max; end if;' end;
    d := replace(d, was, now_);
  end loop;
  drop function public.tutor_save_result(uuid, text, integer, integer, integer); execute d;
end $$;
revoke all on function public.tutor_save_result(uuid, text, integer, integer, integer, integer) from public, anon;
grant execute on function public.tutor_save_result(uuid, text, integer, integer, integer, integer) to authenticated;

do $$ declare f text := 'public.results_import(jsonb,boolean)'; begin
  perform pg_temp.patch(f, 'tops constant int[] := array[40,30,30];', 'tops int[];');
  perform pg_temp.patch(f, 'i := 0;' || chr(10), 'i := 0;' || chr(10) || '    select array[s.attendance_max, s.ca_max, s.exams_max] into tops from public.grading_schemes s where s.id = coalesce((select e.scheme_id from public.applications a join public.exam_results e on e.application_id = a.id
      where upper(a.student_id) = sid and upper(e.course_code) = course and a.admission_decision = ''approved'' and a.admin_archived_at is null and e.grading_model = ''attendance_ca_exams_40_30_30'' limit 1), public.grading_current());' || chr(10));
end $$;

-- Screens are told which rules each result uses.
select pg_temp.patch('public.results_overview(uuid,text)', 'e.total, e.band,', 'e.total, e.band, e.scheme_id,');
select pg_temp.patch('public.tutor_roster()', 'er.total,er.band,', 'er.total,er.band,er.scheme_id,');
select pg_temp.patch('public.student_academic_record(uuid)', '''total'',er.total,''band'',er.band,', '''total'',er.total,''band'',er.band,''scheme_id'',er.scheme_id,');
do $$ declare f text := 'public.my_full_result()'; begin
  perform pg_temp.patch(f, 'avg_ numeric; who text;', 'avg_ numeric; who text; rules int;');
  perform pg_temp.patch(f, 'e.grading_model,' || chr(10), 'e.grading_model, e.scheme_id,' || chr(10));
  perform pg_temp.patch(f, '''items'', items, ''total'', total,', '''items'', items, ''scheme_id'', scheme_id, ''limits'', case when not legacy then (select jsonb_build_object(''attendance'', s.attendance_max, ''ca'', s.ca_max, ''exams'', s.exams_max) from public.grading_schemes s where s.id = scheme_id) end, ''total'', total,');
  perform pg_temp.patch(f, '''grade'', case when avg_ >= 70 then ''Distinction'' when avg_ >= 60 then ''Credit'' when avg_ >= 50 then ''Pass'' else ''Fail'' end,',
    '''grade'', public.grading_band(rules, avg_), ''bands'', (select s.bands from public.grading_schemes s where s.id = rules),');
  perform pg_temp.patch(f, '  select coalesce(nullif(trim(coalesce(a.form_data->>''surname''', '  select max((x->>''scheme_id'')::int) into rules from jsonb_array_elements(rows) x;' || chr(10) || '  select coalesce(nullif(trim(coalesce(a.form_data->>''surname''');
end $$;

-- What every signed-in page needs: today's rules, and older ones for results that still use them.
create function public.grading_rules() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Please sign in.'; end if;
  return public.grading_json(public.grading_current()) || jsonb_build_object('since', (select created_at from public.grading_schemes where id = public.grading_current()),
    'older', coalesce((select jsonb_object_agg(id, public.grading_json(id)) from public.grading_schemes where id <> public.grading_current() and id in (select scheme_id from public.exam_results)), '{}'::jsonb));
end $$;

-- Checks new rules and says what they would change; saves them only with p_save. Administrators only.
create function public.grading_save(p_rules jsonb, p_save boolean default false) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a int; c int; e int; b jsonb; x jsonb; clean jsonb := '[]'; last_min int := 101; still boolean := true; names text[] := '{}'; nm text; cur public.grading_schemes%rowtype; fresh int; caps boolean; r record;
  drafts int; marked int; kept int; who text; bad text := null;
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can change the grading rules.'; end if;
  begin a := (p_rules->>'attendance')::int; c := (p_rules->>'ca')::int; e := (p_rules->>'exams')::int; exception when others then bad := 'Score limits must be whole numbers.'; end;
  b := p_rules->'bands';
  if bad is null and (a is null or c is null or e is null or least(a, c, e) < 1) then bad := 'Attendance, CA and Exams each need a limit of at least 1.';
  elsif bad is null and a + c + e <> 100 then bad := format('The three limits must add up to 100. They add up to %s.', a + c + e);
  elsif bad is null and (b is null or jsonb_typeof(b) <> 'array' or jsonb_array_length(b) not between 2 and 10) then bad := 'Use between 2 and 10 grades.'; end if;
  if bad is null then
    for x in select value from jsonb_array_elements(b) loop
      nm := regexp_replace(trim(coalesce(x->>'name', '')), '\s+', ' ', 'g');
      if nm = '' or length(nm) > 30 or nm ~ '[<>|[:cntrl:]]' then bad := 'Each grade needs a name of up to 30 letters.'; exit; end if;
      if lower(nm) = any (names) then bad := format('The grade “%s” is there twice.', nm); exit; end if;
      if coalesce(x->>'min', '') !~ '^[0-9]{1,3}$' or (x->>'min')::int > 100 then bad := format('“%s” needs a whole number from 0 to 100.', nm); exit; end if;
      if (x->>'min')::int >= last_min then bad := format('“%s” must start lower than the grade above it.', nm); exit; end if;
      if coalesce((x->>'pass')::boolean, false) and not still then bad := format('“%s” cannot be a pass when a higher grade is not.', nm); exit; end if;
      still := coalesce((x->>'pass')::boolean, false); last_min := (x->>'min')::int; names := names || lower(nm);
      clean := clean || jsonb_build_object('name', nm, 'min', last_min, 'pass', still);
    end loop;
    if bad is null and last_min <> 0 then bad := 'The lowest grade must start at 0.'; end if;
    if bad is null and not (clean->0->>'pass')::boolean then bad := 'At least the highest grade must be a pass.'; end if;
  end if;
  if bad is not null then raise exception using errcode = '22023', message = bad; end if;
  if p_save then lock table public.exam_results in share row exclusive mode; end if;
  select * into cur from public.grading_schemes where id = public.grading_current();
  caps := (a, c, e) is distinct from (cur.attendance_max, cur.ca_max, cur.exams_max);
  select count(*) filter (where published_at is null and locked_at is null), count(*) filter (where published_at is null and locked_at is null and num_nonnulls(attendance, ca, exams) > 0), count(*) filter (where published_at is not null or locked_at is not null)
    into drafts, marked, kept from public.exam_results where grading_model = 'attendance_ca_exams_40_30_30';
  x := jsonb_build_object('changed', caps or clean <> cur.bands, 'limits_changed', caps, 'drafts', drafts, 'marks_converted', case when caps then marked else 0 end, 'published_kept', kept);
  if not p_save or not (x->>'changed')::boolean then return x || '{"saved":false}'; end if;
  insert into public.grading_schemes(attendance_max, ca_max, exams_max, bands, created_by) values (a, c, e, clean, auth.uid()) returning id into fresh;
  perform set_config('ahct.grading_change', 'on', true);
  -- Marks typed under the old limits keep their share: 36 out of 40 becomes 27 out of 30.
  update public.exam_results t set scheme_id = fresh, attendance = round(t.attendance * a::numeric / s.attendance_max), ca = round(t.ca * c::numeric / s.ca_max), exams = round(t.exams * e::numeric / s.exams_max),
      updated_at = case when caps then now() else t.updated_at end, revision_no = case when caps then coalesce(t.revision_no, 1) + 1 else t.revision_no end
    from public.grading_schemes s where s.id = t.scheme_id and t.grading_model = 'attendance_ca_exams_40_30_30' and t.published_at is null and t.locked_at is null;
  perform set_config('ahct.grading_change', '', true);
  -- Marks from the Exam Portal are worked out again from the exam itself.
  for r in select application_id, course_code from public.exam_results where scheme_id = fresh and exams_source = 'exam_portal' and caps loop perform public.course_exam_sync(r.application_id, r.course_code); end loop;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, 'grading_rules_changed', 'grading:' || fresh,
    format('Limits %s/%s/%s to %s/%s/%s; grades %s to %s; %s unpublished results moved, %s published results kept their rules', cur.attendance_max, cur.ca_max, cur.exams_max, a, c, e, cur.bands, clean, drafts, kept));
  return x || jsonb_build_object('saved', true, 'rules', public.grading_rules());
end $$;

revoke all on function public.grading_current(), public.grading_band(integer, numeric), public.grading_json(integer), public.grading_for(uuid, text), public.exam_results_apply_grading(), public.grading_rules(), public.grading_save(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.grading_rules(), public.grading_save(jsonb, boolean) to authenticated;
