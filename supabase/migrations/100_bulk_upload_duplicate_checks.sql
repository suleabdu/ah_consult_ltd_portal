-- V20.9: duplicate checks for both bulk uploads (students and course results).
-- One set of rules decides whether two people look the same, so the preview and the final save always agree.

-- 1. Comparable forms: "O'Neil, Ada" = "ada oneil"; 0801 234 5678 = +234 801 234 5678 = 8012345678.
create or replace function public.person_name_key(p_name text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(string_agg(w, ' ' order by w), '') from (select distinct w from regexp_split_to_table(lower(translate(coalesce(p_name, ''), '''’`.', '')), '[^[:alnum:]]+') w where w <> '') x $$;
create or replace function public.phone_key(p_phone text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when length(d) >= 7 then right(d, 10) end from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') d) x $$;
revoke all on function public.person_name_key(text), public.phone_key(text) from public, anon, authenticated;

-- 2. Students. "block": certainly the same person (same email, or same name with the same phone number or date of birth).
--    "confirm": only the name or only the phone number matches, so an officer must say it is a different person.
--    People created by the upload itself (p_batch) are not compared with their own rows.
create or replace function public.bulk_registration_matches(p_rows jsonb, p_batch uuid default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with f as (
    select (x->>'row_number')::int rn, lower(trim(x->>'email')) em, n nm, public.person_name_key(n) nk, public.phone_key(x->'data'->>'phone') ph, nullif(x->'data'->>'date_of_birth', '') dob
    from jsonb_array_elements(p_rows) x, lateral (select trim(concat_ws(' ', x->'data'->>'first_name', x->'data'->>'surname')) n) y
  ), known as (
    select lower(u.email) em, lower(p.email) em2, k.nm, public.person_name_key(k.nm) nk, public.phone_key(p.phone) ph, public.phone_key(a.form_data->>'phone') ph2, nullif(a.form_data->>'dob', '') dob,
      coalesce(nullif(k.nm, ''), 'an existing account') || coalesce(' (' || a.student_id || ')', '') who
    from auth.users u left join public.profiles p on p.id = u.id
    left join lateral (select form_data, student_id from public.applications where user_id = u.id order by (student_id is not null) desc, created_at desc limit 1) a on true,
    lateral (select coalesce(nullif(trim(concat_ws(' ', a.form_data->>'firstName', a.form_data->>'surname')), ''), p.full_name, '') nm) k
    where p_batch is null or not exists (select 1 from public.manual_import_rows m where m.batch_id = p_batch and m.invited_user_id = u.id)
  ), pairs as (
    select f.rn, 'known' src, k.who, coalesce(f.em in (k.em, k.em2), false) em, f.nk <> '' and f.nk = k.nk nm, coalesce(f.ph in (k.ph, k.ph2), false) ph, coalesce(f.dob = k.dob, false) dob from f join known k
      on f.em in (k.em, k.em2) or (f.nk <> '' and f.nk = k.nk) or f.ph in (k.ph, k.ph2)
    union all
    select a.rn, 'file', 'row ' || b.rn || ' (' || b.nm || ')', coalesce(a.em = b.em, false), a.nk <> '' and a.nk = b.nk, coalesce(a.ph = b.ph, false), coalesce(a.dob = b.dob, false) from f a join f b
      on a.rn <> b.rn and (a.em = b.em or (a.nk <> '' and a.nk = b.nk) or a.ph = b.ph)
  ), judged as (
    select rn, em or (nm and (ph or dob)) block, case
      when em and src = 'known' then 'This email already belongs to ' || who
      when em then 'Same email as ' || who
      when nm and (ph or dob) then case src when 'known' then 'Already registered: ' else 'Same person as ' end || who || '. Same name and ' || case when ph and dob then 'phone number and date of birth' when ph then 'phone number' else 'date of birth' end
      when nm then 'Same name as ' || who else 'Same phone number as ' || who end || '.' reason from pairs
  ), ranked as (select *, row_number() over (partition by rn order by block desc, reason) place, bool_or(block) over (partition by rn) any_block from judged)
  select coalesce(jsonb_agg(jsonb_build_object('row', rn, 'kind', case when any_block then 'block' else 'confirm' end, 'reason', reason) order by rn), '[]')
  from (select rn, any_block, string_agg(reason, ' ' order by place) reason from ranked where place <= 3 and block = any_block group by rn, any_block) t $$;
revoke all on function public.bulk_registration_matches(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.bulk_registration_matches(jsonb, uuid) to service_role;
comment on function public.bulk_registration_matches(jsonb, uuid) is 'Finds students in a bulk registration file who are repeated or already registered. Used by the admin-bulk-import function before and at the moment of saving.';

-- 3. Course results: every copy of a repeated row is refused, and marks that may be for another person need confirming.
--    Everything else is as in migration 099.
create or replace function public.results_import(p_rows jsonb, p_save boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; out_rows jsonb := '[]'; n int := 0; sid text; course text; app public.applications%rowtype; hits int; old public.exam_results%rowtype;
  v text; k text; marks int[]; tops constant int[] := array[40,30,30]; msg text; state text; who text; nm text; before jsonb; warn text; key text; twin text; dups jsonb; counts jsonb := '{"new":0,"change":0,"same":0,"error":0}'; i int;
begin
  if not public.results_can('upload') then raise exception using errcode = '42501', message = 'You do not have permission to upload results.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception using errcode = '22023', message = 'The file has no results in it.'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception using errcode = '22023', message = 'Upload up to 1,000 results at a time.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  -- Every copy of a repeated student and course is refused: nobody can know which one is right.
  select coalesce(jsonb_object_agg(pair, places), '{}') into dups from (select pair, string_agg(place, ', ' order by ord) places from (
    select upper(trim(coalesce(x->>'student_id', ''))) || '|' || upper(trim(coalesce(x->>'course_code', ''))) pair, coalesce(x->>'row', (ord + 1)::text) place, ord from jsonb_array_elements(p_rows) with ordinality e(x, ord)) y
    where pair !~ '^[|]|[|]$' group by pair having count(*) > 1) z;
  for r in select value from jsonb_array_elements(p_rows) loop
    n := n + 1; msg := null; state := null; nm := null; before := null; warn := null; marks := '{}'; old := null; app := null;
    sid := upper(trim(coalesce(r->>'student_id', ''))); course := upper(trim(coalesce(r->>'course_code', ''))); i := 0;
    if sid = '' or course = '' then msg := 'Student ID and Course Code are both needed.'; end if;
    foreach k in array array['attendance','ca','exams'] loop
      i := i + 1; v := trim(coalesce(r->>k, ''));
      if v ~ '^[0-9]{1,3}([.]0+)?$' and v::numeric <= tops[i] then marks := marks || v::numeric::int;
      elsif msg is null then msg := (array['Attendance','CA','Exams'])[i] || case when v = '' then ' is empty. Type 0 only if the mark really is zero.' else ' must be a whole number from 0 to ' || tops[i] || '.' end; end if;
    end loop;
    key := sid || '|' || course;
    if dups ? key then msg := 'This student and course are in the file more than once (rows ' || (dups->>key) || '). Keep one row.'; end if;
    if msg is null then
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
        format('Uploaded from a spreadsheet: attendance=%s; ca=%s; exams=%s; before=%s', marks[1], marks[2], marks[3], coalesce(before::text, 'none')) || coalesce('; confirmed after this warning: ' || warn, ''));
    end if;
    counts := jsonb_set(counts, array[state], to_jsonb((counts->>state)::int + 1));
    out_rows := out_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('row', coalesce(r->'row', to_jsonb(n + 1)), 'student_id', left(sid, 40), 'course_code', left(course, 40), 'name', nm, 'state', state, 'message', msg, 'check', case when msg is null then warn end, 'before', before,
      'total', case when cardinality(marks) = 3 then marks[1] + marks[2] + marks[3] end)));
  end loop;
  return jsonb_build_object('saved', p_save, 'counts', counts, 'rows', out_rows);
end $$;
revoke all on function public.results_import(jsonb, boolean) from public, anon;
grant execute on function public.results_import(jsonb, boolean) to authenticated;
