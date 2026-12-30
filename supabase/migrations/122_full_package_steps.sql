-- V20.33: a Full Package is taken step by step, or all at once.
-- Courses of one name at rising levels (Revit Beginner, Intermediate, Professional) are taken one level per intake;
-- different courses are all taken in the same intake. A course kept for later leaves class lists, marking and averages.
-- A result opens as soon as one course is published, and says what is left.
create or replace function pg_temp.patch_times(p_fn text, p_was text, p_now text, p_times int default 1) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> p_times then raise exception 'patch % : expected % match(es) for %', p_fn, p_times, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. what is taken when ----------
alter table public.application_courses
  add column in_package boolean not null default false,
  add column taking text not null default 'now' check (taking in ('now', 'later')),
  add column intake_id uuid,
  add column plan_by text not null default 'auto' check (plan_by in ('auto', 'staff', 'student')),
  add column unlocked boolean not null default false,
  add column repeat_from timestamptz,
  add constraint application_courses_later_waits check (taking = 'now' or deferred);
comment on column public.application_courses.intake_id is 'The intake this course is taken in; empty means the intake of the application. Checked by the functions of migration 122 and counted by intake_use.';
comment on column public.application_courses.taking is 'later: part of the package, kept for a later intake. It is also marked deferred, so every list, upload and average leaves it out.';
create index application_courses_intake_idx on public.application_courses(intake_id) where intake_id is not null;
alter table public.course_additions add column repeat boolean not null default false;
alter table public.portal_rules add column package_months integer not null default 24 check (package_months between 3 and 60);

create table public.package_passes (
  application_id uuid primary key references public.applications(id) on delete cascade,
  reference text not null unique,
  issued_at timestamptz not null default now()
);
comment on table public.package_passes is 'The package reference a student uses to add the next course of their package without paying again.';
create table public.exam_result_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  course_code text not null, result jsonb not null, reason text not null,
  archived_by uuid, archived_at timestamptz not null default now()
);
comment on table public.exam_result_history is 'The earlier result of a course that is being repeated.';
create index exam_result_history_app_idx on public.exam_result_history(application_id);
alter table public.package_passes enable row level security; alter table public.exam_result_history enable row level security;
revoke all on public.package_passes, public.exam_result_history from public, anon, authenticated;
grant select on public.package_passes, public.exam_result_history to service_role;

create function public.course_level(p_category text) returns integer language sql immutable set search_path = public, pg_temp as $$
  select case when lower(coalesce(p_category, '')) ~ '^\s*(beg|bas|found|level 1)' then 1 when lower(coalesce(p_category, '')) ~ '^\s*(int|level 2)' then 2 when lower(coalesce(p_category, '')) ~ '^\s*(pro|adv|exp|level 3)' then 3 end $$;
create function public.course_name_key(p_name text) returns text language sql immutable set search_path = public, pg_temp as $$
  select regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '\y(beginners?|basics?|foundation|intermediate|professional|advanced|expert|level [0-9])\y', '', 'g'), '[^a-z0-9]+', '', 'g') $$;
-- Null: no published result. True or false: passed or not, under the rules the result was marked by.
create function public.course_passed(p_application uuid, p_course text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (b->>'pass')::boolean from public.grading_schemes g, jsonb_array_elements(g.bands) b where g.id = r.scheme_id and b->>'name' = r.band limit 1), r.total >= 50, false)
  from public.exam_results r where r.application_id = p_application and r.course_code = p_course and r.published_at is not null and r.grading_model <> 'needs_review' $$;
-- The nearest lower level of the same course in the package that is not passed yet.
create function public.package_waits_for(p_application uuid, p_course text) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select low.course_code from public.application_courses me join public.courses c on c.code = me.course_code
    join public.application_courses low on low.application_id = me.application_id and low.in_package and low.course_code <> me.course_code
    join public.courses l on l.code = low.course_code and public.course_name_key(l.name) = public.course_name_key(c.name) and public.course_level(l.category) < public.course_level(c.category)
  where me.application_id = p_application and me.course_code = p_course and me.in_package and not me.unlocked and public.course_passed(p_application, low.course_code) is not true
  order by public.course_level(l.category) limit 1 $$;

-- Works out the plan by itself. It never touches a course a person has planned, or one with marks.
create function public.package_plan_auto(p_application uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pack text; n int; k text; ref text := ''; bytes bytea; admitted boolean;
begin
  select package_code, admission_decision = 'approved' into pack, admitted from public.applications where id = p_application;
  if pack is null then
    update public.application_courses set in_package = false, deferred = case when taking = 'later' then false else deferred end, taking = 'now', intake_id = null where application_id = p_application and (in_package or taking = 'later');
    return;
  end if;
  update public.application_courses ac set in_package = true from public.courses c where ac.application_id = p_application and c.code = ac.course_code and c.in_full_package and ac.fee_ngn = 0 and not ac.in_package;
  update public.application_courses ac set taking = 'later', deferred = true
    where ac.application_id = p_application and ac.in_package and ac.plan_by = 'auto' and ac.taking = 'now' and not ac.deferred
      and public.package_waits_for(p_application, ac.course_code) is not null
      and not exists (select 1 from public.exam_results r where r.application_id = ac.application_id and r.course_code = ac.course_code and (num_nonnulls(r.attendance, r.ca, r.exams) > 0 or r.published_at is not null));
  if admitted and not exists (select 1 from public.package_passes where application_id = p_application) then
    loop
      bytes := decode(md5(gen_random_uuid()::text), 'hex'); ref := '';
      for n in 0..7 loop ref := ref || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + get_byte(bytes, n) % 31, 1); end loop;
      ref := 'PKG-' || left(ref, 4) || '-' || right(ref, 4);
      insert into public.package_passes(application_id, reference) values (p_application, ref) on conflict do nothing;
      exit when exists (select 1 from public.package_passes where application_id = p_application);
    end loop;
  end if;
end $$;
create function public.package_plan_courses() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare x uuid;
begin
  for x in select distinct i.application_id from added i join public.applications a on a.id = i.application_id where a.package_code is not null loop perform public.package_plan_auto(x); end loop;
  return null;
end $$;
create trigger package_plan_courses after insert on public.application_courses referencing new table as added for each statement execute function public.package_plan_courses();
create function public.package_plan_application() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin perform public.package_plan_auto(new.id); return null; end $$;
create trigger package_plan_application after update of package_code, admission_decision on public.applications for each row
  when (old.package_code is distinct from new.package_code or (new.package_code is not null and new.admission_decision = 'approved' and old.admission_decision is distinct from new.admission_decision)) execute function public.package_plan_application();

-- ---------- 2. reading the plan ----------
create function public.package_view(p_application uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select ac.course_code, k.name, k.category, public.course_level(k.category) lvl, ac.taking, ac.deferred, ac.unlocked, ac.intake_id, coalesce(ac.intake_id, case when ac.taking = 'now' then a.intake_id end) as in_intake,
      public.course_passed(ac.application_id, ac.course_code) as passed, public.package_waits_for(ac.application_id, ac.course_code) as waits,
      exists (select 1 from public.exam_results r where r.application_id = ac.application_id and r.course_code = ac.course_code and num_nonnulls(r.attendance, r.ca, r.exams, r.published_at) > 0) as marked,
      (select d.status from public.course_additions d where d.application_id = ac.application_id and d.course_code = ac.course_code and d.repeat and d.status in ('pending_payment', 'payment_claimed', 'approval_pending') limit 1) as repeating
    from public.application_courses ac join public.applications a on a.id = ac.application_id join public.courses k on k.code = ac.course_code where ac.application_id = p_application and ac.in_package),
  s as (select c.*, case when passed then 'passed' when passed = false then 'failed' when taking = 'later' and waits is not null then 'locked' when taking = 'later' then 'ready' when deferred then 'deferred' else 'now' end as state from c)
  select case when a.package_code is null then null else jsonb_build_object('application_id', a.id, 'student_id', a.student_id, 'package', coalesce(p.name, 'Full Package'), 'reference', w.reference, 'issued_at', w.issued_at,
      'expires_at', w.issued_at + make_interval(months => t.package_months), 'expired', coalesce(w.issued_at + make_interval(months => t.package_months) < now(), false), 'months', t.package_months,
      'total', (select count(*) from s), 'passed', (select count(*) from s where state = 'passed'), 'steps', exists (select 1 from s x join s y on x.course_code <> y.course_code and public.course_name_key(x.name) = public.course_name_key(y.name)),
      'courses', coalesce((select jsonb_agg(jsonb_build_object('code', s.course_code, 'name', s.name, 'category', s.category, 'state', s.state, 'marked', s.marked, 'unlocked', s.unlocked, 'intake_id', s.intake_id, 'intake', (select label from public.intakes where id = s.in_intake),
          'waits_for', (select w2.name || ' (' || w2.category || ')' from public.courses w2 where w2.code = s.waits), 'repeating', s.repeating) order by s.name, s.lvl nulls last, s.course_code) from s), '[]'::jsonb)) end
  from public.applications a left join public.packages p on p.code = a.package_code left join public.package_passes w on w.application_id = a.id cross join public.portal_rules t where a.id = p_application $$;

-- Intakes a course can be planned for, or taken in.
create function public.package_intakes(p_open_only boolean) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'open', (opens_at is null or opens_at <= now())) order by year, month, opens_at), '[]'::jsonb) from public.intakes
  where is_active and archived_at is null and (closes_at is null or closes_at >= now()) and (not p_open_only or opens_at is null or opens_at <= now()) $$;

create function public.my_package(p_application uuid default null) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare aid uuid;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Please sign in to see your package.'; end if;
  select id into aid from public.applications where user_id = auth.uid() and admission_decision = 'approved' and package_code is not null and status not in ('expired', 'rejected') and (p_application is null or id = p_application) order by created_at desc limit 1;
  if aid is null then return null; end if;
  return public.package_view(aid) || jsonb_build_object('intakes', public.package_intakes(true));
end $$;

create function public.package_may_see(p_application uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (coalesce(public.can_read('results'), false) or public.has_role('administrator', 'academic', 'registrar')
    or (public.has_role('tutor') and exists (select 1 from public.application_courses ac where ac.application_id = p_application and public.can_teach_course(ac.course_code)))) $$;
create function public.package_plan(p_application uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.package_may_see(p_application) then raise exception using errcode = '42501', message = 'You do not have access to this student''s package.'; end if;
  return public.package_view(p_application) || jsonb_build_object('intakes', public.package_intakes(false), 'can', jsonb_build_object('override', public.has_role('administrator', 'academic'),
    'courses', coalesce((select jsonb_agg(ac.course_code) from public.application_courses ac where ac.application_id = p_application and ac.in_package and (public.has_role('administrator', 'academic') or (public.has_role('tutor') and public.can_teach_course(ac.course_code)))), '[]'::jsonb)));
end $$;

-- ---------- 3. changing the plan ----------
-- Staff: 'now' (from the present or a chosen intake), 'next' (the next intake) or 'intake' (a chosen later one).
create function public.package_plan_set(p_application uuid, p_course text, p_when text, p_intake uuid default null, p_reason text default null) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; ac public.application_courses%rowtype; k public.courses%rowtype; waits text; boss boolean := public.has_role('administrator', 'academic'); target uuid := p_intake; lbl text; why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not coalesce(boss or (public.has_role('tutor') and public.can_teach_course(p_course)), false) then raise exception using errcode = '42501', message = 'Only the course tutor, the Academic Coordinator or an administrator can plan this course.'; end if;
  select * into a from public.applications where id = p_application for update;
  if a.id is null or a.admission_decision <> 'approved' or a.admin_archived_at is not null then raise exception using errcode = '22023', message = 'This student is not active.'; end if;
  select * into ac from public.application_courses where application_id = a.id and course_code = p_course for update;
  if ac.course_code is null or not ac.in_package then raise exception using errcode = '22023', message = 'This course is not part of the student''s package.'; end if;
  select * into k from public.courses where code = p_course;
  if p_when not in ('now', 'next', 'intake') then raise exception using errcode = '22023', message = 'Choose when the course is taken.'; end if;
  if exists (select 1 from public.exam_results where application_id = a.id and course_code = p_course and published_at is not null) then raise exception using errcode = '22023', message = 'This result is published, so its place in the package cannot change.'; end if;
  if p_when <> 'now' and exists (select 1 from public.exam_results where application_id = a.id and course_code = p_course and num_nonnulls(attendance, ca, exams) > 0) then
    raise exception using errcode = '22023', message = 'This course already has marks. Clear or move the marks first, then plan it for a later intake.'; end if;
  if p_when = 'intake' and p_intake is null then raise exception using errcode = '22023', message = 'Choose the intake.'; end if;
  if p_intake is not null and not exists (select 1 from public.intakes where id = p_intake and archived_at is null) then raise exception using errcode = '22023', message = 'Choose an intake from the list.'; end if;
  if p_when = 'now' then
    waits := public.package_waits_for(a.id, p_course);
    if waits is not null then
      if not boss then raise exception using errcode = '42501', message = (select format('%s (%s) must be passed first. The Academic Coordinator can allow an exception.', name, category) from public.courses where code = waits); end if;
      if why is null or char_length(why) not between 5 and 300 then raise exception using errcode = '22023', message = (select format('%s (%s) is not passed yet. Say why this student may go on, in 5 to 300 characters.', name, category) from public.courses where code = waits); end if;
    end if;
    -- Join the courses the student is on now; when there are none, the intake that is open, or their own.
    if target is null then
      select coalesce(o.intake_id, a.intake_id) into target from public.application_courses o where o.application_id = a.id and o.course_code <> p_course and not o.deferred and public.course_passed(a.id, o.course_code) is null order by o.intake_id nulls last limit 1;
      if not found then target := coalesce((select (x->>'id')::uuid from jsonb_array_elements(public.package_intakes(true)) x limit 1), a.intake_id); end if;
    end if;
    update public.application_courses set taking = 'now', deferred = false, intake_id = nullif(target, a.intake_id), plan_by = 'staff', unlocked = unlocked or waits is not null where application_id = a.id and course_code = p_course;
  else
    if p_when = 'next' then target := null; end if;
    update public.application_courses set taking = 'later', deferred = true, intake_id = target, plan_by = 'staff' where application_id = a.id and course_code = p_course;
    delete from public.exam_results where application_id = a.id and course_code = p_course and published_at is null and num_nonnulls(attendance, ca, exams) = 0;
  end if;
  select label into lbl from public.intakes where id = target;
  insert into public.student_notifications(user_id, title, message, kind, action_url, metadata) values (a.user_id, 'Your package plan was updated',
    k.name || ' (' || k.category || ') ' || case when p_when = 'now' then 'is now one of your current courses' || coalesce(', in ' || lbl, '') else 'is planned for ' || coalesce(lbl, 'your next intake') end || '.', 'info', 'portal#courses', jsonb_build_object('application_id', a.id, 'course', p_course));
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'package_plan_changed', coalesce(a.student_id, a.id::text), p_course || ': ' || case p_when when 'now' then 'taking now' when 'next' then 'next intake' else 'later' end || coalesce(', ' || lbl, '') || coalesce('; ' || why, ''));
  return public.package_plan(a.id);
end $$;

-- The student adds the next course of the package with their reference. No fee, no new application, the same student ID.
create function public.package_add_course(p_application uuid, p_course text, p_reference text, p_intake uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; ac public.application_courses%rowtype; w public.package_passes%rowtype; k public.courses%rowtype; waits text; lbl text;
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'Please sign in first.'; end if;
  select * into a from public.applications where id = p_application and user_id = auth.uid() and admission_decision = 'approved' and admin_archived_at is null and status not in ('expired', 'rejected') for update;
  if a.id is null then raise exception using errcode = '42501', message = 'Your package was not found.'; end if;
  select * into w from public.package_passes where application_id = a.id;
  if w.reference is null or regexp_replace(upper(coalesce(p_reference, '')), '[^A-Z0-9]', '', 'g') <> replace(w.reference, '-', '') then raise exception using errcode = '22023', message = 'This is not your package reference. Copy it from your package card.'; end if;
  if w.issued_at + make_interval(months => (select package_months from public.portal_rules)) < now() then raise exception using errcode = '22023', message = 'Your package has expired. Please contact the Academic Office.'; end if;
  select * into ac from public.application_courses where application_id = a.id and course_code = p_course and in_package for update;
  if ac.course_code is null then raise exception using errcode = '22023', message = 'This course is not part of your package.'; end if;
  if ac.taking <> 'later' then raise exception using errcode = '22023', message = 'You are already on this course.'; end if;
  waits := public.package_waits_for(a.id, p_course);
  if waits is not null then raise exception using errcode = '22023', message = (select format('This opens after you pass %s (%s) and the result is published.', name, category) from public.courses where code = waits); end if;
  select label into lbl from public.intakes where id = p_intake and is_active and archived_at is null and (opens_at is null or opens_at <= now()) and (closes_at is null or closes_at >= now());
  if lbl is null then raise exception using errcode = '22023', message = 'Choose an intake that is open now.'; end if;
  select * into k from public.courses where code = p_course;
  update public.application_courses set taking = 'now', deferred = false, intake_id = nullif(p_intake, a.intake_id), plan_by = 'student' where application_id = a.id and course_code = p_course;
  insert into public.student_notifications(user_id, title, message, kind, action_url, metadata) values (a.user_id, 'Course added from your package', k.name || ' (' || k.category || ') starts with ' || lbl || '. There is nothing to pay.', 'success', 'portal#courses', jsonb_build_object('application_id', a.id, 'course', p_course));
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'package_course_added', coalesce(a.student_id, a.id::text), p_course || ' in ' || lbl || ', package reference checked');
  return public.my_package(a.id);
end $$;

-- A pass that opens the next level tells the student.
create function public.package_next_open() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; u uuid;
begin
  if public.course_passed(new.application_id, new.course_code) is not true then return null; end if;
  select user_id into u from public.applications where id = new.application_id and package_code is not null;
  if u is null then return null; end if;
  for x in select c.name, c.category, c.code from public.application_courses ac join public.courses c on c.code = ac.course_code join public.courses done on done.code = new.course_code
      where ac.application_id = new.application_id and ac.in_package and ac.taking = 'later' and public.course_name_key(c.name) = public.course_name_key(done.name) and public.course_level(c.category) > public.course_level(done.category) and public.package_waits_for(new.application_id, ac.course_code) is null loop
    insert into public.student_notifications(user_id, title, message, kind, action_url, metadata) values (u, 'The next course of your package is open', x.name || ' (' || x.category || ') can now be added with your package reference. There is nothing to pay.', 'success', 'portal#courses', jsonb_build_object('course', x.code));
  end loop;
  return null;
end $$;
create trigger package_next_open after update of published_at on public.exam_results for each row when (new.published_at is not null and old.published_at is null) execute function public.package_next_open();

create function public.package_months_save(p_months integer) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can change this.'; end if;
  if p_months is null or p_months not between 3 and 60 then raise exception using errcode = '22023', message = 'Choose from 3 to 60 months.'; end if;
  update public.portal_rules set package_months = p_months, updated_by = auth.uid(), updated_at = now();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'package_months_changed', 'package_months', p_months || ' months');
end $$;
select pg_temp.patch_times('public.portal_rules_get()', $a$'calendar_required', calendar_required)$a$, $b$'calendar_required', calendar_required, 'package_months', package_months)$b$);

-- ---------- 4. repeating a course that was not passed ----------
create function public.package_can_repeat(p_application uuid, p_course text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.application_courses where application_id = p_application and course_code = p_course and in_package) and coalesce(not public.course_passed(p_application, p_course), false) $$;
create function public.package_repeat(p_application uuid, p_course text, p_fee integer) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.package_can_repeat(p_application, p_course) then raise exception using errcode = '22023', message = 'This course has no published result to repeat.'; end if;
  insert into public.exam_result_history(application_id, course_code, result, reason, archived_by) select application_id, course_code, to_jsonb(r), 'Repeated', auth.uid() from public.exam_results r where application_id = p_application and course_code = p_course;
  update public.application_courses set repeat_from = now(), taking = 'now', deferred = false, plan_by = 'staff', intake_id = coalesce((select (x->>'id')::uuid from jsonb_array_elements(public.package_intakes(true)) x limit 1), intake_id) where application_id = p_application and course_code = p_course;
  delete from public.exam_results where application_id = p_application and course_code = p_course;
  update public.applications set total_ngn = coalesce(total_ngn, 0) + p_fee where id = p_application;
end $$;
-- Exams from before the repeat no longer fill the Exams mark.
select pg_temp.patch_times('public.course_exam_mark(uuid,text)', 'where a.id = p_application)', 'where a.id = p_application
      and not exists (select 1 from public.application_courses ac where ac.application_id = p_application and ac.course_code = p_course and ac.repeat_from > coalesce(e.opens_at, e.created_at)))');
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'if public.course_addition_block(a.id) is not null then', 'if public.course_addition_block(a.id) is not null and not public.package_can_repeat(a.id, p_course) then');
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'where application_id=a.id and course_code=p_course) then
    raise exception', 'where application_id=a.id and course_code=p_course) and not public.package_can_repeat(a.id, p_course) then
    raise exception');
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'if a.package_code is not null and c.in_full_package then', 'if a.package_code is not null and c.in_full_package and not public.package_can_repeat(a.id, p_course) then');
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'insert into public.course_additions(application_id,course_code,fee_ngn,status,note)
  values(a.id,c.code,fee,', 'insert into public.course_additions(repeat,application_id,course_code,fee_ngn,status,note)
  values(public.package_can_repeat(a.id, p_course),a.id,c.code,fee,');
select pg_temp.patch_times('public.admin_review_addition(uuid,text,text)', 'insert into public.application_courses(application_id,course_code,fee_ngn)', 'if r.repeat then perform public.package_repeat(a.id, r.course_code, r.fee_ngn); end if;
    insert into public.application_courses(application_id,course_code,fee_ngn)');
-- A course kept for later still uses its place in the package.
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'where application_id=a.id and coalesce(deferred,false)=false;', $b$where application_id=a.id and (not deferred or taking='later');$b$);
select pg_temp.patch_times('public.request_course_addition(uuid,text)', 'and coalesce(ac.deferred,false)=false', $b$and (not ac.deferred or ac.taking='later')$b$);
select pg_temp.patch_times('public.admin_add_course(uuid,text,jsonb,boolean)', 'where application_id = a.id and not coalesce(deferred, false);', $b$where application_id = a.id and (not deferred or taking = 'later');$b$);
select pg_temp.patch_times('public.admin_add_course(uuid,text,jsonb,boolean)', 'and not coalesce(ac.deferred, false))', $b$and (not ac.deferred or ac.taking = 'later'))$b$);
select pg_temp.patch_times('public.student_course_addition_options(uuid)', 'and coalesce(acn.deferred,false)=false', $b$and (not acn.deferred or acn.taking='later')$b$);
select pg_temp.patch_times('public.student_course_addition_options(uuid)', 'and coalesce(ace.deferred,false)=false', $b$and (not ace.deferred or ace.taking='later')$b$);

-- ---------- 5. each course follows its own intake ----------
select pg_temp.patch_times('public.attendance_report(text,uuid)', 'join public.intakes i on i.id = ap.intake_id', 'join public.intakes i on i.id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.attendance_report(text,uuid)', 'lt.intake_id = ap.intake_id', 'lt.intake_id = i.id');
select pg_temp.patch_times('public.attendance_report(text,uuid)', 'or ap.intake_id = p_intake', 'or i.id = p_intake');
select pg_temp.patch_times('public.can_read_course_material(text)', 'lt.intake_id=ap.intake_id', 'lt.intake_id=coalesce(ac.intake_id,ap.intake_id)');
select pg_temp.patch_times('public.can_read_course_material(text)', 'm.intake_id=ap.intake_id', 'm.intake_id=coalesce(ac.intake_id,ap.intake_id)');
select pg_temp.patch_times('public.can_write_submission_file(text)', 's.intake_id = a.intake_id', 's.intake_id = coalesce(ac.intake_id, a.intake_id)');
select pg_temp.patch_times('public.lecture_student_ids(uuid)', 'lt.intake_id = ap.intake_id', 'lt.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.my_learning()', 'lt.intake_id = ap.intake_id', 'lt.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.my_learning()', 'm.intake_id = ap.intake_id', 'm.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.portal_data()', 's.intake_id = ap.intake_id', 's.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.portal_data()', 'lt.intake_id = ap.intake_id', 'lt.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.portal_data()', 'e.intake_id = ap.intake_id', 'e.intake_id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.portal_data()', '            ac.deferred,
', '            ac.deferred, ac.taking, ac.in_package, (select ci.label from public.intakes ci where ci.id = ac.intake_id) as intake_label,
');
select pg_temp.patch_times('public.submit_assignment(uuid,uuid,text,text)', 's.intake_id <> a.intake_id', 's.intake_id <> coalesce((select ac.intake_id from public.application_courses ac where ac.application_id=a.id and ac.course_code=s.course_code), a.intake_id)');
select pg_temp.patch_times('public.tutor_roster()', 'ap.intake_id, i.label', $b$i.id intake_id, ac.in_package package, i.label$b$);
select pg_temp.patch_times('public.tutor_roster()', 'join public.intakes i on i.id=ap.intake_id', 'join public.intakes i on i.id=coalesce(ac.intake_id,ap.intake_id)');
select pg_temp.patch_times('public.portal_exam_course_roster(text)', 'on i.id = ap.intake_id', 'on i.id = coalesce(ac.intake_id, ap.intake_id)');
select pg_temp.patch_times('public.academic_calendar_guard_marks()', 'select intake_id into v_intake from public.applications where id = new.application_id;', 'select coalesce((select ac.intake_id from public.application_courses ac where ac.application_id = a.id and ac.course_code = new.course_code), a.intake_id) into v_intake from public.applications a where a.id = new.application_id;');
select pg_temp.patch_times('public.academic_calendar_published()', 'select a.intake_id into v_intake', 'select coalesce((select ac.intake_id from public.application_courses ac join public.intakes ci on ci.id = ac.intake_id where ac.application_id = a.id and not ac.deferred order by ci.year desc, ci.month desc limit 1), a.intake_id) into v_intake');
select pg_temp.patch_times('public.intake_use(uuid)', $a$union all select 'lectures'$a$, $b$union all select 'package courses', count(*) from public.application_courses where intake_id = p_id
    union all select 'lectures'$b$);
select pg_temp.patch_times('public.admin_student_360_detail(uuid)', $a$'deferred',ac.deferred)$a$, $b$'deferred',ac.deferred,'taking',ac.taking,'in_package',ac.in_package)$b$);
select pg_temp.patch_times('public.student_academic_record(uuid)', $a$'deferred',ac.deferred,$a$, $b$'deferred',ac.deferred,'taking',ac.taking,$b$);
select pg_temp.patch_times('public.results_import(jsonb,boolean)', $a$then 'This student is not active on this course.'$a$, $b$then case when exists (select 1 from public.applications a join public.application_courses c on c.application_id = a.id where upper(a.student_id) = sid and upper(c.course_code) = course and c.taking = 'later') then 'This student takes this course in a later intake. Set it to Taking now in their package first.' else 'This student is not active on this course.' end$b$);
select pg_temp.patch_times('public.portal_exam_problem(uuid,text)', 'select coalesce(ac.deferred, false) deferred from', 'select coalesce(ac.deferred, false) deferred, ac.taking from');
select pg_temp.patch_times('public.portal_exam_problem(uuid,text)', 'coalesce(k.deferred, false) def', $b$coalesce(k.deferred, false) def, coalesce(k.taking = 'later', false) later$b$);
select pg_temp.patch_times('public.portal_exam_problem(uuid,text)', 'when exists (select 1 from apps where ok and not arch and on_course) then', $b$when exists (select 1 from apps where ok and not arch and later) then 'later'
    when exists (select 1 from apps where ok and not arch and on_course) then$b$);
select pg_temp.patch_times('public.portal_exam_problem_text(text)', $a$when 'not_on_course'$a$, $b$when 'later' then 'takes this course in a later intake' when 'not_on_course'$b$);

-- Course results: the intake of each course, who is on a package, and what is kept for later.
select pg_temp.patch_times('public.results_overview(uuid,text)', 'i.label intake_label, ac.course_code,', 'i.label intake_label, ac.course_code, ac.in_package package,');
select pg_temp.patch_times('public.results_overview(uuid,text)', 'left join public.intakes i on i.id = a.intake_id', 'left join public.intakes i on i.id = coalesce(ac.intake_id, a.intake_id)');
select pg_temp.patch_times('public.results_overview(uuid,text)', 'or a.intake_id = p_intake', 'or i.id = p_intake');
select pg_temp.patch_times('public.results_overview(uuid,text)', $a$    'rows', coalesce($a$, $b$    'later', coalesce((select jsonb_agg(to_jsonb(y) order by y.name, y.course_code) from (
      select a.id application_id, a.student_id, ac.course_code, coalesce(nullif(trim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), pr.full_name, 'Student') name,
        (select label from public.intakes where id = ac.intake_id) planned, public.package_waits_for(a.id, ac.course_code) waits_for
      from public.applications a join public.application_courses ac on ac.application_id = a.id and ac.taking = 'later' left join public.profiles pr on pr.id = a.user_id
      where a.admission_decision = 'approved' and a.student_id is not null and a.admin_archived_at is null and (p_intake is null or coalesce(ac.intake_id, a.intake_id) = p_intake) and (p_course is null or ac.course_code = p_course) limit 1000) y), '[]'::jsonb),
    'rows', coalesce($b$);

-- ---------- 6. a result opens course by course ----------
-- Complete: every course the student is on now is published. Ready: at least one is.
create function public.application_results_complete(p_application uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.application_courses ac where ac.application_id = p_application and not ac.deferred)
    and not exists (select 1 from public.application_courses ac left join public.exam_results r on r.application_id = ac.application_id and r.course_code = ac.course_code and r.published_at is not null and r.grading_model <> 'needs_review'
      where ac.application_id = p_application and not ac.deferred and r.id is null) $$;
create or replace function public.application_results_ready(p_application uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.application_courses ac join public.exam_results r on r.application_id = ac.application_id and r.course_code = ac.course_code and r.published_at is not null and r.grading_model <> 'needs_review'
    where ac.application_id = p_application and not ac.deferred) $$;
select pg_temp.patch_times('public.portal_data()', 'having public.application_results_ready(a.id)', 'having public.application_results_complete(a.id)');
select pg_temp.patch_times('public.portal_exam_result_open(uuid)', 'and public.application_results_ready(a.id)', $b$and exists (select 1 from public.exam_results r where r.application_id = a.id and r.course_code = e.course_code and r.published_at is not null and r.grading_model <> 'needs_review')$b$);
update public.notification_templates set title = 'Your result is ready', body = 'A course result is published. Open Results in your Student Portal to see and print it.' where key = 'result_published';

create or replace function public.my_full_result() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
declare me uuid := auth.uid(); v_email text; a public.applications%rowtype; rows jsonb; rest jsonb; n int; ready int; avg_ numeric; who text; rules int;
begin
  if me is null then raise exception using errcode = '42501', message = 'Please sign in to view your results.'; end if;
  select lower(email) into v_email from auth.users where id = me;
  select * into a from public.applications where user_id = me and status not in ('expired','rejected') and coalesce(admission_decision, 'pending') <> 'rejected'
    and exists (select 1 from public.application_courses ac where ac.application_id = applications.id)
   order by (admission_decision = 'approved') desc, created_at desc limit 1;
  with mine as (
    select e.id, e.title, e.course_code, coalesce(t.mode, e.exam_mode) as mode, t.absent, t.submitted_at, (t.status <> 'in_progress' and not t.needs_marking and t.final_score is not null) as done
    from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.portal_exam_attempts t on t.id = public.portal_exam_result_attempt(c.id, false)
    where (c.user_id = me or c.email = v_email) and e.course_code is not null
  ), course as (
    select ac.course_code, ac.taking, ac.intake_id, ac.in_package from public.application_courses ac where a.id is not null and ac.application_id = a.id and (not ac.deferred or ac.taking = 'later')
    union select m.course_code, 'now', null::uuid, false from mine m where a.id is null
  ), sums as (
    select k.course_code, k.taking, k.in_package, (select label from public.intakes where id = coalesce(k.intake_id, case when k.taking = 'now' then a.intake_id end)) as intake, co.name, co.category, r.*, x.*, coalesce(r.grading_model = 'legacy_ca_exam_obj_prac', false) as legacy
    from course k join public.courses co on co.code = k.course_code
    left join lateral (select e.id as rid, e.attendance, e.ca, e.legacy_ca, e.exams, e.exam_obj, e.exam_prac, e.total, e.band, e.published_at, e.grading_model, e.scheme_id,
        e.published_at is not null and e.grading_model <> 'needs_review' as ok from public.exam_results e where e.application_id = a.id and e.course_code = k.course_code) r on true
    left join lateral (select jsonb_agg(jsonb_build_object('title', m.title, 'mode', m.mode, 'absent', coalesce(m.absent, false), 'sat', m.submitted_at) order by m.submitted_at) as items
      from mine m where m.course_code = k.course_code) x on true
  )
  select count(*), count(*) filter (where ok), round(avg(total) filter (where ok), 1),
    coalesce(jsonb_agg(jsonb_build_object('code', course_code, 'name', name, 'category', category, 'ready', true, 'source', 'course', 'intake', intake,
      'attendance', case when not legacy then attendance end, 'ca', case when legacy then coalesce(legacy_ca, ca) else ca end, 'exams', case when not legacy then exams end,
      'objective', case when legacy then exam_obj end, 'practical', case when legacy then exam_prac end,
      'items', items, 'scheme_id', scheme_id, 'limits', case when not legacy then (select jsonb_build_object('attendance', s.attendance_max, 'ca', s.ca_max, 'exams', s.exams_max) from public.grading_schemes s where s.id = scheme_id) end, 'total', total, 'grade', band, 'published_at', published_at) order by public.course_level(category), category, name) filter (where ok), '[]'::jsonb),
    -- What is still to come: which parts are recorded, never a mark.
    coalesce(jsonb_agg(jsonb_build_object('code', course_code, 'name', name, 'category', category, 'ready', false, 'when', taking, 'intake', intake,
      'waits_for', case when taking = 'later' then (select w.name || ' (' || w.category || ')' from public.courses w where w.code = public.package_waits_for(a.id, course_code)) end,
      'progress', jsonb_build_object('attendance', attendance is not null, 'ca', ca is not null, 'exams', exams is not null, 'published', false)) order by taking desc, public.course_level(category), category, name) filter (where ok is not true), '[]'::jsonb)
  into n, ready, avg_, rows, rest from sums;
  if n = 0 then return jsonb_build_object('state', 'none', 'total', 0, 'published', 0, 'courses', '[]'::jsonb); end if;
  if ready = 0 then return jsonb_build_object('state', 'held', 'total', n, 'published', 0, 'enrolled', a.id is not null, 'courses', rest, 'package', (select name from public.packages where code = a.package_code)); end if;
  select max((x->>'scheme_id')::int) into rules from jsonb_array_elements(rows) x;
  select coalesce(nullif(trim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), p.full_name) into who from public.profiles p where p.id = me;
  return jsonb_build_object('state', 'ready', 'complete', ready = n, 'total', n, 'published', ready, 'courses', rows, 'left', rest, 'package', (select name from public.packages where code = a.package_code), 'average', avg_,
    'grade', public.grading_band(rules, avg_), 'bands', (select s.bands from public.grading_schemes s where s.id = rules),
    'signatory', (select public.signature_json(e.approved_signature, e.approved_at) from public.exam_results e join public.application_courses ac on ac.application_id = e.application_id and ac.course_code = e.course_code and not ac.deferred
        where e.application_id = a.id and e.published_at is not null and e.approved_signature is not null order by e.approved_at desc nulls last limit 1),
    'student', jsonb_build_object('name', who, 'gender', nullif(a.form_data->>'gender', ''), 'dob', nullif(a.form_data->>'dob', ''), 'passport_path', a.passport_path, 'student_id', a.student_id, 'intake', (select label from public.intakes where id = a.intake_id), 'admitted', a.admission_decision = 'approved'),
    'reference', 'AHR-' || upper(left(replace(a.id::text, '-', ''), 10)),
    'published_at', (select max((x->>'published_at')::timestamptz) from jsonb_array_elements(rows) x),
    'institution', public.portal_exam_slip_identity() - 'logo_mime');
end $function$;

-- A result statement may hold the courses published so far. A certificate needs every course of the package, passed.
select pg_temp.patch_times('public.ahct_academic_document_eligibility(uuid,text)', ' where ac.application_id=p_application and coalesce(ac.deferred,false)=false;
 select count(distinct r.course_code)', $b$ where ac.application_id=p_application and (not ac.deferred or (p_key='certificate' and ac.taking='later'));
 select count(distinct r.course_code)$b$);
select pg_temp.patch_times('public.ahct_academic_document_eligibility(uuid,text)', $a$if (total_courses=0 or reviewed_courses<total_courses) then$a$, $b$if p_key='academic_transcript' and (total_courses=0 or reviewed_courses<total_courses) then$b$);

-- ---------- 7. who may call what ----------
revoke all on function public.course_level(text), public.course_name_key(text), public.course_passed(uuid, text), public.package_waits_for(uuid, text), public.package_plan_auto(uuid), public.package_plan_courses(), public.package_plan_application(), public.package_view(uuid),
  public.package_intakes(boolean), public.package_may_see(uuid), public.package_next_open(), public.package_can_repeat(uuid, text), public.package_repeat(uuid, text, integer), public.application_results_complete(uuid),
  public.my_package(uuid), public.package_plan(uuid), public.package_plan_set(uuid, text, text, uuid, text), public.package_add_course(uuid, text, text, uuid), public.package_months_save(integer) from public, anon, authenticated;
grant execute on function public.my_package(uuid), public.package_plan(uuid), public.package_plan_set(uuid, text, text, uuid, text), public.package_add_course(uuid, text, text, uuid), public.package_months_save(integer) to authenticated;

-- ---------- 8. students already on a package ----------
do $$ declare x uuid; begin for x in select id from public.applications where package_code is not null and status not in ('expired', 'rejected') loop perform public.package_plan_auto(x); end loop; end $$;
