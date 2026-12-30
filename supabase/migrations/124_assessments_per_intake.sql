-- V20.35: the administrator chooses the assessments (Attendance, CA, Exams and, for example, an Assignment or a Project).
-- Up to six, worth 100 together. An intake can have its own set. Assessments are added or removed only while nobody in
-- the intake has a mark; names, limits and grades can still change, as before (109).

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- 1. The rules -------------------------------------------------------------------------------------------------------
alter table public.grading_schemes add column parts jsonb, add column standard boolean not null default true;
alter table public.grading_schemes drop constraint grading_schemes_total_100, drop constraint grading_schemes_attendance_max_check, drop constraint grading_schemes_ca_max_check, drop constraint grading_schemes_exams_max_check;
update public.grading_schemes set parts = jsonb_build_array(jsonb_build_object('key','attendance','label','Attendance','max',attendance_max), jsonb_build_object('key','ca','label','CA','max',ca_max), jsonb_build_object('key','exams','label','Exams','max',exams_max));
create function public.grading_schemes_parts() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- Rules restored from an older backup have the three usual assessments.
  if new.parts is null then new.parts := jsonb_build_array(jsonb_build_object('key','attendance','label','Attendance','max',new.attendance_max), jsonb_build_object('key','ca','label','CA','max',new.ca_max), jsonb_build_object('key','exams','label','Exams','max',new.exams_max)); end if;
  select coalesce(max((p->>'max')::int) filter (where p->>'key' = 'attendance'), 0), coalesce(max((p->>'max')::int) filter (where p->>'key' = 'ca'), 0), coalesce(max((p->>'max')::int) filter (where p->>'key' = 'exams'), 0)
    into new.attendance_max, new.ca_max, new.exams_max from jsonb_array_elements(new.parts) p;
  if new.exams_max < 1 or (select sum((p->>'max')::int) from jsonb_array_elements(new.parts) p) <> 100 then raise exception using errcode = '22023', message = 'The limits must add up to 100.'; end if;
  return new;
end $$;
revoke all on function public.grading_schemes_parts() from public, anon, authenticated;
create trigger grading_schemes_parts before insert or update on public.grading_schemes for each row execute function public.grading_schemes_parts();
alter table public.grading_schemes alter column parts set not null;
comment on column public.grading_schemes.parts is 'The assessments in order: [{"key":"attendance","label":"Attendance","max":40}, ...]. A maximum of 0 in the three older columns means the assessment is not used.';

-- An intake with its own rules. Every other intake uses the newest standard rules.
create table public.grading_intakes (
  intake_id uuid primary key references public.intakes(id) on delete cascade,
  scheme_id integer not null references public.grading_schemes(id),
  updated_at timestamptz not null default now()
);
alter table public.grading_intakes enable row level security;
revoke all on public.grading_intakes from public, anon, authenticated;
grant select on public.grading_intakes to service_role;

create or replace function public.grading_current() returns integer language sql stable security definer set search_path = public, pg_temp as $$ select max(id) from public.grading_schemes where standard $$;
create function public.grading_current(p_intake uuid) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select scheme_id from public.grading_intakes where intake_id = p_intake), (select max(id) from public.grading_schemes where standard)) $$;
create function public.result_intake(p_application uuid, p_course text) returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select intake_id from public.application_courses where application_id = p_application and course_code = p_course), (select intake_id from public.applications where id = p_application)) $$;
create or replace function public.grading_for(p_application uuid, p_course text) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select scheme_id from public.exam_results where application_id = p_application and course_code = p_course and grading_model = 'attendance_ca_exams_40_30_30'), public.grading_current(public.result_intake(p_application, p_course))) $$;
create or replace function public.grading_json(p_scheme integer) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', id, 'attendance', attendance_max, 'ca', ca_max, 'exams', exams_max, 'parts', parts, 'bands', bands) from public.grading_schemes where id = p_scheme $$;
-- "Attendance 0-40, CA 0-30 and Exams 0-30"
create function public.grading_limits(p_scheme integer) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select regexp_replace(string_agg(format('%s 0-%s', p->>'label', p->>'max'), ', ' order by n), ', ([^,]*)$', ' and \1') from public.grading_schemes s, jsonb_array_elements(s.parts) with ordinality x(p, n) where s.id = p_scheme $$;
create function public.grading_keys(p_parts jsonb) returns text[] language sql immutable set search_path = public, pg_temp as $$
  select coalesce(array_agg(p->>'key' order by p->>'key'), '{}') from jsonb_array_elements(p_parts) p $$;
revoke all on function public.grading_current(uuid), public.result_intake(uuid, text), public.grading_limits(integer), public.grading_keys(jsonb) from public, anon, authenticated;
grant execute on function public.grading_current(uuid), public.result_intake(uuid, text), public.grading_limits(integer), public.grading_keys(jsonb) to service_role;

-- 2. The marks -------------------------------------------------------------------------------------------------------
alter table public.exam_results add column extra jsonb not null default '{}'::jsonb constraint exam_results_extra_check check (jsonb_typeof(extra) = 'object');
comment on column public.exam_results.extra is 'Marks of the added assessments, by key: {"project": 18}. Attendance, CA and Exams keep their own columns.';
alter table public.exam_results alter column total drop expression;
alter table public.exam_results drop constraint exam_results_published_complete_check,
  add constraint exam_results_published_complete_check check (published_at is null or grading_model <> 'attendance_ca_exams_40_30_30' or total is not null);

-- The marks of one result in the order of the rules.
create function public.result_marks(p public.exam_results, p_parts jsonb) returns integer[] language sql immutable set search_path = public, pg_temp as $$
  select array_agg(case x->>'key' when 'attendance' then p.attendance when 'ca' then p.ca when 'exams' then p.exams else (p.extra->>(x->>'key'))::int end order by n) from jsonb_array_elements(p_parts) with ordinality e(x, n) $$;
revoke all on function public.result_marks(public.exam_results, jsonb) from public, anon, authenticated;
grant execute on function public.result_marks(public.exam_results, jsonb) to service_role;

create or replace function public.exam_results_apply_grading() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.grading_schemes%rowtype; t integer; std constant text := 'attendance_ca_exams_40_30_30'; marks int[]; clean jsonb := '{}'; p jsonb; v text; bad boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.scheme_id is null then new.scheme_id := case when new.grading_model = std then public.grading_current(public.result_intake(new.application_id, new.course_code)) else 1 end; end if;
  elsif new.grading_model is distinct from old.grading_model then new.scheme_id := case when new.grading_model = std then public.grading_current(public.result_intake(new.application_id, new.course_code)) else 1 end;
  elsif coalesce(current_setting('ahct.grading_change', true), '') <> 'on' then new.scheme_id := old.scheme_id; end if;
  select * into s from public.grading_schemes where id = new.scheme_id;
  if new.grading_model = std then
    -- Only the assessments of these rules are kept, each within its limit.
    if s.attendance_max = 0 then new.attendance := null; end if;
    if s.ca_max = 0 then new.ca := null; end if;
    for p in select value from jsonb_array_elements(s.parts) loop
      v := case p->>'key' when 'attendance' then new.attendance::text when 'ca' then new.ca::text when 'exams' then new.exams::text else new.extra->>(p->>'key') end;
      if v is null then continue; end if;
      if v !~ '^\d{1,3}$' or v::int > (p->>'max')::int then bad := true; exit; end if;
      if p->>'key' not in ('attendance', 'ca', 'exams') then clean := clean || jsonb_build_object(p->>'key', v::int); end if;
    end loop;
    if bad then raise exception using errcode = '22023', message = 'Scores must be ' || public.grading_limits(s.id) || '.'; end if;
    new.extra := clean; marks := public.result_marks(new, s.parts);
    if array_position(marks, null) is null then select sum(m) into t from unnest(marks) m; end if;
  else
    new.extra := '{}';
    t := case new.grading_model when 'legacy_ca_exam_obj_prac' then coalesce(new.legacy_ca, new.ca, 0) + coalesce(new.exam_obj, 0) + coalesce(new.exam_prac, 0) end;
  end if;
  new.total := t;
  new.band := public.grading_band(new.scheme_id, t);
  return new;
end $$;

select pg_temp.patch('public.exam_results_keep_approval()', '(new.attendance, new.ca, new.exams, new.exam_obj', '(new.attendance, new.ca, new.exams, new.extra, new.exam_obj');
select pg_temp.patch('public.exam_results_keep_approval()', '(old.attendance, old.ca, old.exams, old.exam_obj', '(old.attendance, old.ca, old.exams, old.extra, old.exam_obj');
select pg_temp.patch('public.academic_calendar_guard_marks()', 'num_nonnulls(new.attendance, new.ca, new.exams)', 'num_nonnulls(new.attendance, new.ca, new.exams, nullif(new.extra, ''{}''))');
select pg_temp.patch('public.academic_calendar_guard_marks()', '(new.attendance, new.ca, new.exams, new.exam_obj, new.exam_prac) is distinct from (old.attendance, old.ca, old.exams, old.exam_obj, old.exam_prac)', '(new.attendance, new.ca, new.exams, new.extra, new.exam_obj, new.exam_prac) is distinct from (old.attendance, old.ca, old.exams, old.extra, old.exam_obj, old.exam_prac)');

-- The release check looks for the older models in the way the total is worked out, which is now the trigger.
select pg_temp.patch('public.release_readiness_snapshot()', 'select pg_get_expr(ad.adbin,ad.adrelid) into total_expr
    from pg_attribute at join pg_attrdef ad on ad.adrelid=at.attrelid and ad.adnum=at.attnum
    where at.attrelid=''public.exam_results''::regclass and at.attname=''total'' and not at.attisdropped;', 'select case when exists (select 1 from pg_trigger where tgrelid=''public.exam_results''::regclass and tgname=''a_exam_results_grading'' and tgenabled=''O'') then pg_get_functiondef(''public.exam_results_apply_grading()''::regprocedure) end into total_expr;');
select pg_temp.patch('public.release_readiness_snapshot()', 'coalesce(total_expr,''Generated total expression was not found.'')', 'case when total_expr is null then ''The rule that works out the total was not found.'' else ''The total is worked out from the assessments of each result; older results keep their own model.'' end');

-- 3. Reading the rules -----------------------------------------------------------------------------------------------
create or replace function public.grading_rules() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare now_ int := public.grading_current();
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Please sign in.'; end if;
  return public.grading_json(now_) || jsonb_build_object('since', (select created_at from public.grading_schemes where id = now_),
    'intakes', coalesce((select jsonb_object_agg(intake_id, scheme_id) from public.grading_intakes), '{}'::jsonb),
    'older', coalesce((select jsonb_object_agg(id, public.grading_json(id)) from public.grading_schemes where id <> now_ and (id in (select scheme_id from public.exam_results) or id in (select scheme_id from public.grading_intakes))), '{}'::jsonb))
    -- Intakes that already have marks: their assessments cannot be added or removed.
    || case when public.has_role('administrator') then jsonb_build_object('scored', coalesce((select jsonb_agg(distinct coalesce(ac.intake_id, a.intake_id)) from public.exam_results e join public.applications a on a.id = e.application_id
      left join public.application_courses ac on ac.application_id = e.application_id and ac.course_code = e.course_code where e.grading_model = 'attendance_ca_exams_40_30_30' and num_nonnulls(e.attendance, e.ca, e.exams, nullif(e.extra, '{}')) > 0), '[]'::jsonb)) else '{}'::jsonb end;
end $$;

-- 4. Changing the rules ----------------------------------------------------------------------------------------------
-- p_rules: {parts:[{key,label,max}], bands:[...]} (or the three older limits). p_intake: that intake only; empty: the standard rules.
drop function public.grading_save(jsonb, boolean);
create function public.grading_save(p_rules jsonb, p_save boolean default false, p_intake uuid default null) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare b jsonb; x jsonb; clean jsonb := '[]'; parts_ jsonb := '[]'; given jsonb := p_rules->'parts'; last_min int := 101; still boolean := true; names text[] := '{}'; nm text; k text; total_ int := 0; cur public.grading_schemes%rowtype; fresh int;
  caps boolean; shape boolean; r record; drafts int; marked int; kept int; pinned text; who text; bad text := null; lbl text; a int; c int; e int;
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can change the grading rules.'; end if;
  if p_intake is not null then
    select label into lbl from public.intakes where id = p_intake;
    if lbl is null then raise exception using errcode = '22023', message = 'Choose an intake from the list.'; end if;
  end if;
  if p_save then lock table public.exam_results in share row exclusive mode; end if;
  select * into cur from public.grading_schemes where id = public.grading_current(p_intake);
  -- The three older limits alone change those three and keep the rest.
  if given is null then select jsonb_agg(p || jsonb_build_object('max', coalesce(p_rules->(p->>'key'), p->'max')) order by n) into given from jsonb_array_elements(cur.parts) with ordinality z(p, n); end if;
  if jsonb_typeof(given) <> 'array' or jsonb_array_length(given) not between 1 and 6 then bad := 'Use between 1 and 6 assessments.'; end if;
  if bad is null then
    for x in select value from jsonb_array_elements(given) loop
      nm := regexp_replace(trim(coalesce(x->>'label', '')), '\s+', ' ', 'g');
      if nm = '' or length(nm) > 24 or nm ~ '[<>|()/[:cntrl:]]' then bad := 'Each assessment needs a name of up to 24 letters.'; exit; end if;
      if lower(nm) = any (names) then bad := format('The assessment “%s” is there twice.', nm); exit; end if;
      if lower(nm) in ('student id', 'student name', 'name', 'course code', 'course', 'total', 'score', 'grade') then bad := format('“%s” is already the name of a column. Choose another name.', nm); exit; end if;
      if coalesce(x->>'max', '') !~ '^[0-9]{1,3}$' then bad := 'Score limits must be whole numbers.'; exit; end if;
      if (x->>'max')::int < 1 then bad := format('%s needs a limit of at least 1.', nm); exit; end if;
      names := names || lower(nm); total_ := total_ + (x->>'max')::int;
      -- An assessment keeps its key when it is renamed, so its marks stay with it. A new one is given a key from its name.
      k := x->>'key';
      if k is null or not k = any (public.grading_keys(cur.parts)) then
        k := coalesce(nullif(left(trim(both '_' from regexp_replace(lower(nm), '[^a-z0-9]+', '_', 'g')), 24), ''), 'part');
        if k ~ '^\d' then k := 'p_' || k; end if;
        if k = 'exam' then k := 'exams'; end if;
      end if;
      while exists (select 1 from jsonb_array_elements(parts_) z where z->>'key' = k) loop k := left(k, 24) || '_2'; end loop;
      parts_ := parts_ || jsonb_build_object('key', k, 'label', nm, 'max', (x->>'max')::int);
    end loop;
  end if;
  if bad is null and not exists (select 1 from jsonb_array_elements(parts_) z where z->>'key' = 'exams') then bad := 'Keep the Exams assessment: marks from the Exam Portal go into it. You can rename it.'; end if;
  if bad is null and total_ <> 100 then bad := format('The limits must add up to 100. They add up to %s.', total_); end if;
  b := p_rules->'bands'; names := '{}';
  if bad is null and (b is null or jsonb_typeof(b) <> 'array' or jsonb_array_length(b) not between 2 and 10) then bad := 'Use between 2 and 10 grades.'; end if;
  if bad is null then
    for x in select value from jsonb_array_elements(b) loop
      nm := regexp_replace(trim(coalesce(x->>'name', '')), '\s+', ' ', 'g');
      if nm = '' or length(nm) > 30 or nm ~ '[<>|[:cntrl:]]' then bad := 'Each grade needs a name of up to 30 letters.'; exit; end if;
      if lower(nm) = any (names) then bad := format('The grade “%s” is there twice.', nm); exit; end if;
      if coalesce(x->>'min', '') !~ '^[0-9]{1,3}$' or (x->>'min')::int > 100 then bad := format('“%s” needs a whole number from 0 to 100.', nm); exit; end if;
      if (x->>'min')::int >= last_min then bad := format('“%s” must start lower than the grade above it.', nm); exit; end if;
      if coalesce((x->>'pass')::boolean, false) and not still then bad := format('“%s” cannot be a pass when a higher grade is not.', nm); exit; end if;
      still := coalesce((x->>'pass')::boolean, false); last_min := (x->>'min')::int; names := names || lower(nm);
      if coalesce(x->>'letter', '') !~ '^([A-Za-z][A-Za-z0-9+-]{0,2})?$' then bad := format('The letter for “%s” can have up to 3 characters, such as A, B+ or F9.', nm); exit; end if;
      clean := clean || (jsonb_build_object('name', nm, 'min', last_min, 'pass', still) || case when coalesce(x->>'letter', '') <> '' then jsonb_build_object('letter', upper(x->>'letter')) else '{}'::jsonb end);
    end loop;
    if bad is null and last_min <> 0 then bad := 'The lowest grade must start at 0.'; end if;
    if bad is null and not (clean->0->>'pass')::boolean then bad := 'At least the highest grade must be a pass.'; end if;
  end if;
  if bad is not null then raise exception using errcode = '22023', message = bad; end if;

  shape := public.grading_keys(parts_) <> public.grading_keys(cur.parts);
  caps := shape or exists (select 1 from jsonb_array_elements(parts_) n join jsonb_array_elements(cur.parts) o on o->>'key' = n->>'key' where o->'max' <> n->'max');
  -- The results these rules cover: one intake, or every intake without its own rules.
  drop table if exists pg_temp.covered;
  create temp table covered on commit drop as select t.id, public.result_intake(t.application_id, t.course_code) intake_id, t.published_at is null and t.locked_at is null as open_, num_nonnulls(t.attendance, t.ca, t.exams, nullif(t.extra, '{}')) > 0 as marked
    from public.exam_results t where t.grading_model = 'attendance_ca_exams_40_30_30';
  delete from pg_temp.covered v where case when p_intake is not null then v.intake_id is distinct from p_intake else exists (select 1 from public.grading_intakes g where g.intake_id = v.intake_id) end;
  if shape and p_intake is not null and exists (select 1 from pg_temp.covered v where v.marked) then
    raise exception using errcode = '22023', message = format('Marks are already entered in %s, so its assessments can no longer be added or removed. You can still rename them or change the limits.', lbl); end if;
  -- New standard assessments leave intakes that already have marks on the ones they started with.
  if shape and p_intake is null then
    select string_agg(i.label, ', ' order by i.opens_at desc) into pinned from public.intakes i where i.id in (select v.intake_id from pg_temp.covered v where v.marked);
    if p_save then insert into public.grading_intakes(intake_id, scheme_id) select distinct v.intake_id, cur.id from pg_temp.covered v where v.marked and v.intake_id is not null; end if;
    delete from pg_temp.covered v where v.intake_id in (select z.intake_id from pg_temp.covered z where z.marked);
  end if;
  select count(*) filter (where open_), count(*) filter (where open_ and v.marked), count(*) filter (where not open_) into drafts, marked, kept from pg_temp.covered v;
  x := jsonb_build_object('changed', parts_ <> cur.parts or clean <> cur.bands, 'limits_changed', caps, 'assessments_changed', shape, 'drafts', drafts, 'marks_converted', case when caps then marked else 0 end, 'published_kept', kept, 'intakes_kept', pinned);
  if not p_save or not (x->>'changed')::boolean then drop table pg_temp.covered; return x || '{"saved":false}'; end if;
  insert into public.grading_schemes(attendance_max, ca_max, exams_max, bands, created_by, parts, standard) values (0, 0, 0, clean, auth.uid(), parts_, p_intake is null) returning id, attendance_max, ca_max, exams_max into fresh, a, c, e;
  if p_intake is not null then insert into public.grading_intakes(intake_id, scheme_id) values (p_intake, fresh) on conflict (intake_id) do update set scheme_id = excluded.scheme_id, updated_at = now(); end if;
  perform set_config('ahct.grading_change', 'on', true);
  -- Marks typed under the old limits keep their share: 36 out of 40 becomes 27 out of 30.
  update public.exam_results t set scheme_id = fresh, attendance = round(t.attendance * a::numeric / nullif(s.attendance_max, 0)), ca = round(t.ca * c::numeric / nullif(s.ca_max, 0)), exams = round(t.exams * e::numeric / s.exams_max),
      extra = coalesce((select jsonb_object_agg(o->>'key', round((t.extra->>(o->>'key'))::numeric * (n->>'max')::numeric / (o->>'max')::numeric)) from jsonb_array_elements(s.parts) o join jsonb_array_elements(parts_) n on n->>'key' = o->>'key' where t.extra ? (o->>'key')), '{}'::jsonb),
      updated_at = case when caps then now() else t.updated_at end, revision_no = case when caps then coalesce(t.revision_no, 1) + 1 else t.revision_no end
    from public.grading_schemes s, pg_temp.covered v where v.id = t.id and v.open_ and s.id = t.scheme_id;
  perform set_config('ahct.grading_change', '', true);
  drop table pg_temp.covered;
  -- Marks from the Exam Portal are worked out again from the exam itself.
  for r in select application_id, course_code from public.exam_results where scheme_id = fresh and exams_source = 'exam_portal' and caps loop perform public.course_exam_sync(r.application_id, r.course_code); end loop;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, 'grading_rules_changed', 'grading:' || fresh,
    coalesce(lbl || ': ', '') || format('Limits %s to %s (%s to %s); grades %s to %s; %s unpublished results moved, %s published results kept their rules',
      (select string_agg(z->>'max', '/' order by n) from jsonb_array_elements(cur.parts) with ordinality q(z, n)), (select string_agg(z->>'max', '/' order by n) from jsonb_array_elements(parts_) with ordinality q(z, n)),
      public.grading_limits(cur.id), public.grading_limits(fresh), cur.bands, clean, drafts, kept) || coalesce('; kept their assessments: ' || pinned, ''));
  return x || jsonb_build_object('saved', true, 'rules', public.grading_rules());
end $$;
revoke all on function public.grading_save(jsonb, boolean, uuid) from public, anon;
grant execute on function public.grading_save(jsonb, boolean, uuid) to authenticated, service_role;

-- 5. Entering marks --------------------------------------------------------------------------------------------------
do $$
declare f text; g text;
begin
  foreach f in array array['public.results_save(uuid,text,integer,integer,integer,text,integer)', 'public.tutor_save_result(uuid,text,integer,integer,integer,integer)'] loop
    g := replace(pg_get_functiondef(f::regprocedure), chr(13), '');
    g := replace(g, 'p_rules integer DEFAULT NULL::integer)', 'p_rules integer DEFAULT NULL::integer, p_extra jsonb DEFAULT NULL::jsonb)');
    g := replace(g, 'num_nonnulls(p_attendance, p_ca, p_exams) = 0', 'num_nonnulls(p_attendance, p_ca, p_exams, nullif(jsonb_strip_nulls(p_extra), ''{}'')) = 0');
    -- The limits are checked in one place, by the trigger on the marks.
    g := regexp_replace(g, '\n  if p_attendance not between 0 and g\.attendance_max.*?end if;', '');
    -- No p_extra: a page from before this update, so the added marks stay as they are.
    g := replace(g, 'exams, exams_source, exam_obj, exam_prac, grading_model', 'exams, extra, exams_source, exam_obj, exam_prac, grading_model');
    g := replace(g, 'p_ca, mark, case when mark = portal', 'p_ca, mark, coalesce(p_extra, ''{}''), case when mark = portal');
    g := replace(g, 'exams = mark, exams_source', 'exams = mark, extra = coalesce(p_extra, old_.extra), exams_source');
    g := replace(g, 'format(''typed by staff;', 'coalesce(nullif(jsonb_strip_nulls(p_extra), ''{}'')::text || ''; '', '''') || format(''typed by staff;');
    g := replace(g, 'format(''model=attendance', 'coalesce(nullif(jsonb_strip_nulls(p_extra), ''{}'')::text || ''; '', '''') || format(''model=attendance');
    if g !~ 'p_extra jsonb' or g !~ 'old_.extra' or g !~ 'coalesce\(p_extra, ''\{\}''\)' or g ~ 'not between 0 and g' then raise exception 'patch % failed', f; end if;
    execute 'drop function ' || f; execute g;
  end loop;
end $$;
revoke all on function public.results_save(uuid,text,integer,integer,integer,text,integer,jsonb), public.tutor_save_result(uuid,text,integer,integer,integer,integer,jsonb) from public, anon;
grant execute on function public.results_save(uuid,text,integer,integer,integer,text,integer,jsonb), public.tutor_save_result(uuid,text,integer,integer,integer,integer,jsonb) to authenticated, service_role;

select pg_temp.patch('public.tutor_bulk_save_results(jsonb)', 'coalesce(nullif(r->>''exams'', '''')::int, old_.exams));', 'coalesce(nullif(r->>''exams'', '''')::int, old_.exams), null, coalesce(old_.extra, ''{}'') || jsonb_strip_nulls(coalesce(r->''extra'', ''{}'')));');
select pg_temp.patch('public.course_exam_sync(uuid,text)', 'm is null and r.attendance is null and r.ca is null', 'm is null and r.attendance is null and r.ca is null and r.extra = ''{}''');
select pg_temp.patch('public.publish_result(uuid)', 'num_nulls(r.attendance, r.ca, r.exams) > 0', 'r.total is null');
select pg_temp.patch('public.publish_result(uuid)', '''Attendance, CA and Exams must all be entered before this result can be published.''', '''These marks must be entered before this result can be published: '' || (select string_agg(p->>''label'', '', '' order by o) from public.grading_schemes s, jsonb_array_elements(s.parts) with ordinality z(p, o), lateral (select public.result_marks(r, s.parts) m) q where s.id = r.scheme_id and q.m[o] is null) || ''.''');
select pg_temp.patch('public.results_approve(uuid[])', 'num_nulls(attendance, ca, exams) = 0', 'total is not null');
select pg_temp.patch('public.results_publish(uuid[])', 'num_nulls(attendance, ca, exams) = 0', 'total is not null');
select pg_temp.patch('public.results_waiting()', 'num_nulls(e.attendance, e.ca, e.exams) = 0', 'e.total is not null');
select pg_temp.patch('public.results_clear(uuid,text,text)', 'coalesce(r.exams::text, ''-''), trim(p_reason))', 'coalesce(r.exams::text, ''-'') || coalesce(''; '' || nullif(r.extra, ''{}'')::text, ''''), trim(p_reason))');
select pg_temp.patch('public.results_move_targets(uuid,text)', 'num_nonnulls(e.attendance, e.ca,', 'num_nonnulls(e.attendance, e.ca, nullif(e.extra, ''{}''),');
select pg_temp.patch('public.results_move(uuid,text,text,text)', 'num_nonnulls(r.attendance, r.ca, typed)', 'num_nonnulls(r.attendance, r.ca, typed, nullif(r.extra, ''{}''))');
select pg_temp.patch('public.results_move(uuid,text,text,text)', '  if r.attendance > g.attendance_max', '  if public.grading_keys(g.parts) <> (select public.grading_keys(parts) from public.grading_schemes where id = r.scheme_id) then
    raise exception using errcode = ''22023'', message = ''The other course has different assessments. Clear the marks and enter them again.''; end if;
  if r.attendance > g.attendance_max');
select pg_temp.patch('public.results_move(uuid,text,text,text)', 'format(''The other course has lower limits: Attendance 0-%s, CA 0-%s and Exams 0-%s. Clear the marks and enter them again.'', g.attendance_max, g.ca_max, g.exams_max)', '''The other course has lower limits: '' || public.grading_limits(g.id) || ''. Clear the marks and enter them again.''');
select pg_temp.patch('public.results_move(uuid,text,text,text)', 'tutor_save_result(p_application, p_to, r.attendance, r.ca, typed)', 'tutor_save_result(p_application, p_to, r.attendance, r.ca, typed, null, r.extra)');
select pg_temp.patch('public.results_move(uuid,text,text,text)', 'typed, r.staff_note)', 'typed, r.staff_note, null, r.extra)');
select pg_temp.patch('public.package_plan_auto(uuid)', 'num_nonnulls(r.attendance, r.ca, r.exams)', 'num_nonnulls(r.attendance, r.ca, r.exams, nullif(r.extra, ''{}''))');
select pg_temp.patch('public.package_view(uuid)', 'num_nonnulls(r.attendance, r.ca, r.exams, r.published_at)', 'num_nonnulls(r.attendance, r.ca, r.exams, nullif(r.extra, ''{}''), r.published_at)');
select pg_temp.patch('public.package_plan_set(uuid,text,text,uuid,text)', 'num_nonnulls(attendance, ca, exams) > 0', 'num_nonnulls(attendance, ca, exams, nullif(extra, ''{}'')) > 0');
select pg_temp.patch('public.package_plan_set(uuid,text,text,uuid,text)', 'num_nonnulls(attendance, ca, exams) = 0', 'num_nonnulls(attendance, ca, exams, nullif(extra, ''{}'')) = 0');

-- Uploads. A row carries its marks by key: attendance, ca and exams on the row, added assessments in "extra". "rules" says which template the file was made from.
create or replace function public.results_import(p_rows jsonb, p_save boolean default false) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; out_rows jsonb := '[]'; n int := 0; sid text; course text; app public.applications%rowtype; hits int; old public.exam_results%rowtype; g public.grading_schemes%rowtype;
  k text; keys text[]; labels text[]; marks int[]; tops int[]; saved int[]; ex int; more jsonb; msg text; state text; who text; nm text; before jsonb; warn text; key text; twin text; dups jsonb; counts jsonb := '{"new":0,"change":0,"same":0,"error":0}'; i int; portal int; tidy jsonb; fixes text[];
begin
  if not public.results_can('upload') then raise exception using errcode = '42501', message = 'You do not have permission to upload results.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception using errcode = '22023', message = 'The file has no results in it.'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception using errcode = '22023', message = 'Upload up to 1,000 results at a time.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  -- Every copy of a repeated student and course is refused: nobody can know which one is right.
  select coalesce(jsonb_object_agg(pair, places), '{}') into dups from (select pair, string_agg(place, ', ' order by ord) places from (
    select upper(replace(public.text_tidy(x->>'student_id'), ' ', '')) || '|' || upper(public.text_tidy(x->>'course_code')) pair, coalesce(x->>'row', (ord + 1)::text) place, ord from jsonb_array_elements(p_rows) with ordinality e(x, ord)) y
    where pair !~ '^[|]|[|]$' group by pair having count(*) > 1) z;
  for r in select value from jsonb_array_elements(p_rows) loop
    n := n + 1; msg := null; state := null; nm := null; before := null; warn := null; marks := '{}'; fixes := '{}'; old := null; app := null; i := 0;
    sid := upper(replace(public.text_tidy(r->>'student_id'), ' ', '')); course := upper(public.text_tidy(r->>'course_code'));
    -- The rules of this student's intake, or the ones the result was already marked under.
    select * into g from public.grading_schemes where id = coalesce((select public.grading_for(a.id, c.course_code) from public.applications a join public.application_courses c on c.application_id = a.id
      where upper(a.student_id) = sid and upper(c.course_code) = course and a.admission_decision = 'approved' and a.admin_archived_at is null limit 1), public.grading_current());
    select array_agg(p->>'key' order by o), array_agg(p->>'label' order by o), array_agg((p->>'max')::int order by o) into keys, labels, tops from jsonb_array_elements(g.parts) with ordinality z(p, o);
    ex := array_position(keys, 'exams');
    if sid = '' or course = '' then msg := 'Student ID and Course Code are both needed.'; end if;
    if msg is null and coalesce(r->>'rules', '') ~ '^\d{1,9}$' and exists (select 1 from public.grading_schemes s where s.id = (r->>'rules')::int and public.grading_keys(s.parts) <> public.grading_keys(g.parts)) then
      msg := 'This student''s intake has other assessments (' || public.grading_limits(g.id) || '). Choose that intake and download its template.'; end if;
    foreach k in array keys loop
      i := i + 1; tidy := public.mark_tidy(case when k in ('attendance', 'ca', 'exams') then r->>k else r->'extra'->>k end, tops[i], true);
      if tidy ? 'error' then msg := coalesce(msg, labels[i] || ' must be a whole number from 0 to ' || tops[i] || ': ' || (tidy->>'error') || '.');
      else marks := array_append(marks, (tidy->>'mark')::int); end if;
      if tidy ? 'note' then fixes := array_append(fixes, labels[i] || ' ' || (tidy->>'note')); end if;
    end loop;
    if msg is null and num_nonnulls(variadic marks) = 0 then msg := 'No mark is entered on this row.'; end if;
    key := sid || '|' || course;
    if dups ? key then msg := 'This student and course are in the file more than once (rows ' || (dups->>key) || '). Keep one row.'; end if;
    if msg is null then
      select count(*) into hits from public.applications a where upper(a.student_id) = sid and a.admission_decision = 'approved' and a.admin_archived_at is null
        and exists (select 1 from public.application_courses c where c.application_id = a.id and upper(c.course_code) = course and not coalesce(c.deferred, false));
      if hits = 0 then msg := case when exists (select 1 from public.applications where upper(student_id) = sid) then case when exists (select 1 from public.applications a join public.application_courses c on c.application_id = a.id where upper(a.student_id) = sid and upper(c.course_code) = course and c.taking = 'later') then 'This student takes this course in a later intake. Set it to Taking now in their package first.' else 'This student is not active on this course.' end else 'No student has this Student ID.' end;
      elsif hits > 1 then msg := 'More than one record has this Student ID and course. Ask an administrator to check.';
      else
        select a.* into app from public.applications a where upper(a.student_id) = sid and a.admission_decision = 'approved' and a.admin_archived_at is null
          and exists (select 1 from public.application_courses c where c.application_id = a.id and upper(c.course_code) = course and not coalesce(c.deferred, false));
        select c.course_code into course from public.application_courses c where c.application_id = app.id and upper(c.course_code) = course;
        nm := nullif(trim(coalesce(app.form_data->>'surname', '') || ' ' || coalesce(app.form_data->>'firstName', '')), '');
        if p_save then perform pg_advisory_xact_lock(hashtextextended('course_result:' || app.id || ':' || course, 0)); end if;
        select * into old from public.exam_results where application_id = app.id and course_code = course for update;
        -- An empty cell keeps the saved mark; an empty Exams cell takes the Exam Portal mark.
        portal := public.course_exam_mark(app.id, course); saved := null;
        if old.grading_model = 'attendance_ca_exams_40_30_30' then
          saved := public.result_marks(old, g.parts);
          select array_agg(coalesce(m, saved[o]) order by o) into marks from unnest(marks) with ordinality z(m, o);
        end if;
        marks[ex] := coalesce(marks[ex], portal);
        if old.id is null then state := 'new';
        elsif saved is not null and marks is not distinct from saved then state := 'same';
        elsif old.published_at is not null or old.locked_at is not null then msg := 'Already published. Reopen it for correction first.';
        else state := 'change'; end if;
        -- Marks that may belong to someone else are saved only after a person confirms them.
        if state in ('new', 'change') then
          key := public.person_name_key(nm); twin := public.person_name_key(r->>'name');
          if twin <> '' and key <> '' and not (string_to_array(twin, ' ') @> string_to_array(key, ' ') or string_to_array(twin, ' ') <@ string_to_array(key, ' ')) then
            warn := 'The file says ' || left(trim(r->>'name'), 80) || ', but this Student ID belongs to ' || nm || '.';
          end if;
          select string_agg(b.student_id, ', ' order by b.student_id) into twin from public.applications b where key <> '' and b.id <> app.id and b.intake_id = app.intake_id and b.admission_decision = 'approved' and b.admin_archived_at is null
            and public.person_name_key(concat_ws(' ', b.form_data->>'surname', b.form_data->>'firstName')) = key
            and exists (select 1 from public.application_courses c where c.application_id = b.id and c.course_code = course and not coalesce(c.deferred, false));
          if twin is not null then warn := concat_ws(' ', warn, 'Another student on this course has the same name (' || twin || '). Check that the marks are for the right one and that the student is not registered twice.'); end if;
          if p_save and warn is not null and coalesce(r->>'confirmed', '') <> 'true' then msg := 'Not saved, because it was not confirmed. ' || warn; end if;
        end if;
        if old.id is not null then before := jsonb_build_object('attendance', old.attendance, 'ca', old.ca, 'exams', old.exams, 'total', old.total) || case when saved is not null then jsonb_build_object('marks', to_jsonb(saved)) else '{}'::jsonb end; end if;
      end if;
    end if;
    if msg is not null then state := 'error'; end if;
    if p_save and state in ('new', 'change') then
      select coalesce(jsonb_object_agg(keys[o], m) filter (where m is not null and keys[o] not in ('attendance', 'ca', 'exams')), '{}') into more from unnest(marks) with ordinality z(m, o);
      if state = 'new' then
        insert into public.exam_results(application_id, course_code, attendance, ca, exams, extra, exams_source, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at)
          values (app.id, course, marks[array_position(keys, 'attendance')], marks[array_position(keys, 'ca')], marks[ex], more, case when marks[ex] = portal then 'exam_portal' else 'manual' end, 0, 0, 'attendance_ca_exams_40_30_30', auth.uid(), 1, now());
      else
        update public.exam_results set attendance = marks[array_position(keys, 'attendance')], ca = marks[array_position(keys, 'ca')], exams = marks[ex], extra = more, exams_source = case when marks[ex] = portal then 'exam_portal' else 'manual' end, exam_obj = 0, exam_prac = 0, grading_model = 'attendance_ca_exams_40_30_30',
          graded_by = auth.uid(), updated_at = now(), revision_no = coalesce(revision_no, 1) + 1 where id = old.id;
      end if;
      insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), case state when 'new' then 'result_saved' else 'result_revised' end, app.id || ':' || course,
        format('Uploaded from a spreadsheet: %s; before=%s', (select string_agg(lower(labels[o]) || '=' || coalesce(m::text, ''), '; ' order by o) from unnest(marks) with ordinality z(m, o)), coalesce(before::text, 'none')) || coalesce('; tidied: ' || nullif(array_to_string(fixes, ', '), ''), '') || coalesce('; confirmed after this warning: ' || warn, ''));
    end if;
    counts := jsonb_set(counts, array[state], to_jsonb((counts->>state)::int + 1));
    out_rows := out_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('row', coalesce(r->'row', to_jsonb(n + 1)), 'student_id', left(sid, 40), 'course_code', left(course, 40), 'name', nm, 'state', state, 'message', msg, 'check', case when msg is null then warn end, 'tidied', case when msg is null and cardinality(fixes) > 0 then to_jsonb(fixes) end, 'before', before,
      'total', case when state <> 'error' and array_position(marks, null) is null then (select sum(m) from unnest(marks) m) end, 'marks', case when state <> 'error' then to_jsonb(marks) end,
      'missing', case when state <> 'error' then (select string_agg(labels[o], ', ' order by o) from unnest(marks) with ordinality z(m, o) where m is null) end)));
  end loop;
  return jsonb_build_object('saved', p_save, 'counts', counts, 'rows', out_rows);
end $$;

-- 6. Showing marks ---------------------------------------------------------------------------------------------------
select pg_temp.patch('public.results_overview(uuid,text)', 'e.exams, e.exams_source,', 'e.exams, e.extra, public.grading_current(coalesce(ac.intake_id, a.intake_id)) rules, e.exams_source,');
select pg_temp.patch('public.tutor_roster()', 'er.total,er.band,er.scheme_id,', 'er.total,er.band,er.extra,er.scheme_id,');
select pg_temp.patch('public.tutor_roster()', 'i.id intake_id, ac.in_package package,', 'i.id intake_id, public.grading_current(i.id) rules, ac.in_package package,');
select pg_temp.patch('public.student_academic_record(uuid)', '''attendance'',er.attendance,''ca'',er.ca,''exams'',er.exams,', '''attendance'',er.attendance,''ca'',er.ca,''exams'',er.exams,''extra'',er.extra,');
select pg_temp.patch('public.published_student_results(uuid)', '''attendance'',er.attendance,''ca'',er.ca,''exams'',er.exams,', '''attendance'',er.attendance,''ca'',er.ca,''exams'',er.exams,''extra'',er.extra,');
select pg_temp.patch('public.portal_data()', '''exams'', er.exams,', '''exams'', er.exams, ''extra'', er.extra,');
select pg_temp.patch('public.admin_student_360_detail(uuid)', '''exams'',er.exams,', '''exams'',er.exams,''extra'',er.extra,');
select pg_temp.patch('public.my_full_result()', 'e.scheme_id,', 'e.scheme_id, e.extra,');
select pg_temp.patch('public.my_full_result()', '''exams'', case when not legacy then exams end,', '''exams'', case when not legacy then exams end, ''extra'', case when not legacy then extra end, ''parts'', case when not legacy then (select s.parts from public.grading_schemes s where s.id = scheme_id) end,');
select pg_temp.patch('public.my_full_result()', 'select k.course_code, k.taking,', 'select public.grading_current(coalesce(k.intake_id, a.intake_id)) as rules_id, k.course_code, k.taking,');
select pg_temp.patch('public.my_full_result()', '''exams'', exams is not null, ''published'', false)', '''exams'', exams is not null, ''published'', false, ''parts'', (select jsonb_agg(jsonb_build_object(''label'', p->>''label'', ''done'', case p->>''key'' when ''attendance'' then attendance is not null when ''ca'' then ca is not null when ''exams'' then exams is not null else coalesce(extra, ''{}'') ? (p->>''key'') end) order by o)
        from public.grading_schemes s, jsonb_array_elements(s.parts) with ordinality z(p, o) where s.id = coalesce(case when not legacy then scheme_id end, rules_id)))');
