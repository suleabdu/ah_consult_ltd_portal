-- V20.8: Course results. Administrators, and any role given the new "Course results" permission, can upload marks from the
-- spreadsheet template, publish them to students and reopen them. Before this only tutors could enter marks, and no page could publish them.

-- 1. A new permission area, "results", three task restrictions and one dashboard tab.
do $$
declare c record; def text;
begin
  for c in select conrelid::regclass t, conname, pg_get_constraintdef(oid) d from pg_constraint
           where contype = 'c' and conrelid in ('public.role_permissions'::regclass, 'public.role_action_restrictions'::regclass, 'public.role_dashboard_hidden_tabs'::regclass) loop
    def := case
      when c.t = 'public.role_permissions'::regclass and c.d like '%''governance_audit''%' then replace(c.d, '''governance_audit''::text', '''governance_audit''::text, ''results''::text')
      when c.t = 'public.role_action_restrictions'::regclass and c.d like '%''governance.role.delete''%' then replace(c.d, '''governance.role.delete''::text', '''governance.role.delete''::text, ''results.upload''::text, ''results.publish''::text, ''results.reopen''::text')
      when c.t = 'public.role_dashboard_hidden_tabs'::regclass and c.d like '%''admin.records''%' then replace(c.d, '''admin.records''::text', '''admin.records''::text, ''admin.results''::text')
    end;
    if def is null or c.d like '%''results%' or c.d like '%''admin.results''%' then continue; end if;
    if def = c.d then raise exception 'Could not extend % on %', c.conname, c.t; end if;
    execute format('alter table %s drop constraint %I', c.t, c.conname);
    execute format('alter table %s add constraint %I %s', c.t, c.conname, def);
  end loop;
end $$;

-- The three functions that save a role keep their own lists. Only the lists change.
do $$
declare x record; def text;
begin
  for x in select * from (values
      ('public.admin_save_role(text,text,text,text[],jsonb)', '''website_settings'']', '''website_settings'',''results'']'),
      ('public.admin_set_role_action_restrictions(text,text[])', '''governance.role.delete'']', '''governance.role.delete'',''results.upload'',''results.publish'',''results.reopen'']'),
      ('public.admin_set_role_hidden_tabs(text,text[])', '''admin.records'',', '''admin.records'',''admin.results'',')) v(f, was, now_) loop
    def := pg_get_functiondef(x.f::regprocedure);
    if position(x.now_ in def) > 0 then continue; end if;
    if position(x.was in def) = 0 then raise exception 'Could not extend %', x.f; end if;
    execute replace(def, x.was, x.now_);
  end loop;
end $$;

-- As before: the academic coordinator decides on results; the registrar can look. An administrator can change this.
insert into public.role_permissions(role, module, level) values ('academic','results','write'), ('registrar','results','read') on conflict (role, module) do nothing;

create or replace function public.results_can(p_action text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_write('results') and public.action_allowed('results.' || p_action), false) $$;
revoke all on function public.results_can(text) from public, anon;
grant execute on function public.results_can(text) to authenticated;

-- 2. Everyone who should have a result: admitted, active on the course, not deferred, not archived.
create or replace function public.results_overview(p_intake uuid default null, p_course text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.can_read('results') and not public.can_write('results') then raise exception using errcode = '42501', message = 'You do not have access to course results.'; end if;
  return jsonb_build_object(
    'can', jsonb_build_object('upload', public.results_can('upload'), 'publish', public.results_can('publish'), 'reopen', public.results_can('reopen')),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.course_code, x.name, x.student_id) from (
      select a.id application_id, a.student_id, i.label intake_label, ac.course_code, e.id result_id, e.attendance, e.ca, e.exams, e.total, e.band,
        e.grading_model, e.published_at, e.locked_at, e.updated_at, st.full_name graded_by,
        coalesce(nullif(trim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), pr.full_name, 'Student') name
      from public.applications a
      join public.application_courses ac on ac.application_id = a.id and not coalesce(ac.deferred, false)
      left join public.intakes i on i.id = a.intake_id
      left join public.profiles pr on pr.id = a.user_id
      left join public.exam_results e on e.application_id = a.id and e.course_code = ac.course_code
      left join public.staff st on st.id = e.graded_by
      where a.admission_decision = 'approved' and a.student_id is not null and a.admin_archived_at is null
        and (p_intake is null or a.intake_id = p_intake) and (p_course is null or ac.course_code = p_course)
      order by ac.course_code, a.student_id limit 3000) x), '[]'::jsonb));
end $$;
revoke all on function public.results_overview(uuid, text) from public, anon;
grant execute on function public.results_overview(uuid, text) to authenticated;

-- 3. Check a spreadsheet, and save it when p_save is true. One set of rules for both, so the preview never promises
--    something the save refuses. A row with a problem is reported and skipped; the others are saved as drafts.
create or replace function public.results_import(p_rows jsonb, p_save boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; out_rows jsonb := '[]'; seen text[] := '{}'; n int := 0; sid text; course text; app public.applications%rowtype; hits int; old public.exam_results%rowtype;
  v text; k text; marks int[]; tops constant int[] := array[40,30,30]; msg text; state text; who text; nm text; before jsonb; counts jsonb := '{"new":0,"change":0,"same":0,"error":0}'; i int;
begin
  if not public.results_can('upload') then raise exception using errcode = '42501', message = 'You do not have permission to upload results.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception using errcode = '22023', message = 'The file has no results in it.'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception using errcode = '22023', message = 'Upload up to 1,000 results at a time.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  for r in select value from jsonb_array_elements(p_rows) loop
    n := n + 1; msg := null; state := null; nm := null; before := null; marks := '{}'; old := null; app := null;
    sid := upper(trim(coalesce(r->>'student_id', ''))); course := upper(trim(coalesce(r->>'course_code', ''))); i := 0;
    if sid = '' or course = '' then msg := 'Student ID and Course Code are both needed.'; end if;
    foreach k in array array['attendance','ca','exams'] loop
      i := i + 1; v := trim(coalesce(r->>k, ''));
      if v ~ '^[0-9]{1,3}([.]0+)?$' and v::numeric <= tops[i] then marks := marks || v::numeric::int;
      elsif msg is null then msg := (array['Attendance','CA','Exams'])[i] || case when v = '' then ' is empty. Type 0 only if the mark really is zero.' else ' must be a whole number from 0 to ' || tops[i] || '.' end; end if;
    end loop;
    if msg is null and (sid || '|' || course) = any (seen) then msg := 'This student and course are in the file more than once.'; end if;
    if msg is null then
      seen := seen || (sid || '|' || course);
      select count(*) into hits from public.applications a where upper(a.student_id) = sid and a.admission_decision = 'approved' and a.admin_archived_at is null
        and exists (select 1 from public.application_courses c where c.application_id = a.id and upper(c.course_code) = course and not coalesce(c.deferred, false));
      if hits = 0 then msg := case when exists (select 1 from public.applications where upper(student_id) = sid) then 'This student is not active on this course.' else 'No student has this Student ID.' end;
      elsif hits > 1 then msg := 'More than one record has this Student ID and course. Ask an administrator to check.';
      else
        select a.* into app from public.applications a where upper(a.student_id) = sid and a.admission_decision = 'approved' and a.admin_archived_at is null
          and exists (select 1 from public.application_courses c where c.application_id = a.id and upper(c.course_code) = course and not coalesce(c.deferred, false));
        select c.course_code into course from public.application_courses c where c.application_id = app.id and upper(c.course_code) = course;
        nm := nullif(trim(coalesce(app.form_data->>'surname', '') || ' ' || coalesce(app.form_data->>'firstName', '')), '');
        if p_save then perform pg_advisory_xact_lock(hashtextextended('course_result:' || app.id || ':' || course, 0)); end if;
        select * into old from public.exam_results where application_id = app.id and course_code = course for update;
        if old.id is null then state := 'new';
        elsif old.published_at is not null or old.locked_at is not null then
          if old.attendance = marks[1] and old.ca = marks[2] and old.exams = marks[3] and old.grading_model = 'attendance_ca_exams_40_30_30' then state := 'same';
          else msg := 'Already published. Reopen it for correction first.'; end if;
        elsif old.attendance = marks[1] and old.ca = marks[2] and old.exams = marks[3] and old.grading_model = 'attendance_ca_exams_40_30_30' then state := 'same';
        else state := 'change'; end if;
        if old.id is not null then before := jsonb_build_object('attendance', old.attendance, 'ca', old.ca, 'exams', old.exams, 'total', old.total); end if;
      end if;
    end if;
    if msg is not null then state := 'error'; end if;
    if p_save and state in ('new', 'change') then
      if state = 'new' then
        insert into public.exam_results(application_id, course_code, attendance, ca, exams, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at)
          values (app.id, course, marks[1], marks[2], marks[3], 0, 0, 'attendance_ca_exams_40_30_30', auth.uid(), 1, now());
      else
        update public.exam_results set attendance = marks[1], ca = marks[2], exams = marks[3], exam_obj = 0, exam_prac = 0, grading_model = 'attendance_ca_exams_40_30_30',
          graded_by = auth.uid(), updated_at = now(), revision_no = coalesce(revision_no, 1) + 1 where id = old.id;
      end if;
      insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), case state when 'new' then 'result_saved' else 'result_revised' end, app.id || ':' || course,
        format('Uploaded from a spreadsheet: attendance=%s; ca=%s; exams=%s; before=%s', marks[1], marks[2], marks[3], coalesce(before::text, 'none')));
    end if;
    counts := jsonb_set(counts, array[state], to_jsonb((counts->>state)::int + 1));
    out_rows := out_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('row', coalesce(r->'row', to_jsonb(n + 1)), 'student_id', left(sid, 40), 'course_code', left(course, 40), 'name', nm, 'state', state, 'message', msg, 'before', before,
      'total', case when cardinality(marks) = 3 then marks[1] + marks[2] + marks[3] end)));
  end loop;
  return jsonb_build_object('saved', p_save, 'counts', counts, 'rows', out_rows);
end $$;
revoke all on function public.results_import(jsonb, boolean) from public, anon;
grant execute on function public.results_import(jsonb, boolean) to authenticated;

-- 4. Publishing and reopening follow the permission instead of two fixed roles. Everything else in them is unchanged.
create or replace function public.notify_result_published(p_result uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid;
begin
  if not public.results_can('publish') then raise exception using errcode = '42501', message = 'You do not have permission to publish results.'; end if;
  select a.user_id into uid from public.exam_results e join public.applications a on a.id = e.application_id where e.id = p_result;
  perform public.emit_student_notification(uid, 'result_published', 'exam_results', p_result, '{}'::jsonb);
end $$;
revoke all on function public.notify_result_published(uuid) from public, anon, authenticated;

create or replace function public.publish_result(p_result uuid)
returns public.exam_results language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.exam_results; who text;
begin
  if not public.results_can('publish') then raise exception using errcode = '42501', message = 'You do not have permission to publish results.'; end if;
  select * into r from public.exam_results where id = p_result for update;
  if not found then raise exception 'Result not found'; end if;
  if r.published_at is not null then return r; end if;
  if r.grading_model = 'needs_review' then raise exception 'Enter this result again with the current marks before publishing it.'; end if;
  update public.exam_results set published_at = now(), published_by = auth.uid() where id = p_result returning * into r;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, 'result_published', p_result::text, 'Result published to student portal');
  perform public.notify_result_published(p_result);
  return r;
end $$;

create or replace function public.results_publish(p_results uuid[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare x uuid; n int := 0;
begin
  if not public.results_can('publish') then raise exception using errcode = '42501', message = 'You do not have permission to publish results.'; end if;
  if p_results is null or cardinality(p_results) not between 1 and 3000 then raise exception using errcode = '22023', message = 'Choose the results to publish.'; end if;
  for x in select id from public.exam_results where id = any (p_results) and published_at is null and grading_model <> 'needs_review' order by id loop
    perform public.publish_result(x); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.results_publish(uuid[]) from public, anon;
grant execute on function public.results_publish(uuid[]) to authenticated;

do $$
declare def text := pg_get_functiondef('public.reopen_result_for_correction(uuid,text)'::regprocedure); was text := 'if not has_role(''administrator'',''academic'') then'; msg text := 'Only an Administrator or Academic Coordinator can reopen results.';
begin
  if position('results_can(''reopen'')' in def) > 0 then return; end if;
  if position(was in def) = 0 or position(msg in def) = 0 then raise exception 'Could not extend reopen_result_for_correction'; end if;
  execute replace(replace(def, was, 'if not public.results_can(''reopen'') then'), msg, 'You do not have permission to reopen results.');
end $$;
