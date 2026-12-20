-- ===== 092: attendance register and course materials library (V20.1) =====
-- Attendance: tutors mark each admitted student present, late, absent or excused for a lecture
--   that has taken place. Students see their own attendance per course; administrators,
--   academic staff and registrars see a course report.
-- Materials: tutors (and administrators / academic staff) publish files per course, for one
--   intake or all intakes. Only students admitted to that course can open them. Files live in the
--   existing private 'materials' bucket, checked by public.can_read_course_material().
-- All writes go through the functions below; the tables have no direct write policies.

-- ---------------------------------------------------------------------------------------------
-- 1. Who may teach a course, and which students belong to a lecture
-- ---------------------------------------------------------------------------------------------
create or replace function public.can_teach_course(p_course text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    has_role('administrator', 'academic')
    or exists (select 1 from public.lecturer_courses lc
               where lc.course_code = p_course and lc.lecturer_id in (select public.my_lecturer_ids()))
  )
$$;
revoke all on function public.can_teach_course(text) from public, anon;
grant execute on function public.can_teach_course(text) to authenticated;

-- Admitted, not deferred students of the lecture's course (and intake, when the lecture has one).
create or replace function public.lecture_student_ids(p_lecture uuid)
returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select distinct ap.id
  from public.lectures lt
  join public.application_courses ac on ac.course_code = lt.course_code and not ac.deferred
  join public.applications ap on ap.id = ac.application_id and ap.admission_decision = 'approved'
  where lt.id = p_lecture and (lt.intake_id is null or lt.intake_id = ap.intake_id)
$$;
revoke all on function public.lecture_student_ids(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Attendance register
-- ---------------------------------------------------------------------------------------------
create table if not exists public.lecture_attendance (
  lecture_id uuid not null references public.lectures on delete cascade,
  application_id uuid not null references public.applications on delete cascade,
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  note text check (note is null or char_length(note) <= 300),
  marked_by uuid references auth.users on delete set null,
  marked_at timestamptz not null default now(),
  primary key (lecture_id, application_id)
);
create index if not exists lecture_attendance_application_idx on public.lecture_attendance(application_id);
alter table public.lecture_attendance enable row level security;
drop policy if exists att_staff_read on public.lecture_attendance;
create policy att_staff_read on public.lecture_attendance for select
  using (has_role('administrator', 'academic', 'registrar', 'operations', 'viewer'));
revoke all on public.lecture_attendance from anon, authenticated;
grant select on public.lecture_attendance to authenticated;

-- The register for one lecture: lecture details and every student with their current mark.
create or replace function public.lecture_register(p_lecture uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare lt record;
begin
  select l.*, c.name course_name, c.category course_category, i.label intake_label
    into lt
  from public.lectures l left join public.courses c on c.code = l.course_code left join public.intakes i on i.id = l.intake_id
  where l.id = p_lecture;
  if not found then raise exception 'Lecture not found.' using errcode = 'P0002'; end if;
  if not public.can_teach_course(lt.course_code) then
    raise exception 'Only the course tutor or academic staff can open this register.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'lecture', jsonb_build_object('id', lt.id, 'title', lt.title, 'held_at', lt.held_at, 'course_code', lt.course_code,
      'course_name', lt.course_name, 'course_category', lt.course_category, 'intake_label', lt.intake_label,
      'can_mark', (lt.held_at::date <= current_date)),
    'students', coalesce((
      select jsonb_agg(x order by x.name) from (
        select ap.id application_id, ap.student_id,
          coalesce(nullif(trim(coalesce(ap.form_data->>'surname', '') || ' ' || coalesce(ap.form_data->>'firstName', '')), ''), pr.full_name, 'Student') name,
          la.status, la.note, la.marked_at
        from public.applications ap
        left join public.profiles pr on pr.id = ap.user_id
        left join public.lecture_attendance la on la.lecture_id = p_lecture and la.application_id = ap.id
        where ap.id in (select public.lecture_student_ids(p_lecture))
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.lecture_register(uuid) from public, anon;
grant execute on function public.lecture_register(uuid) to authenticated;

-- Save marks: p_marks = [{"application_id": "...", "status": "present|late|absent|excused", "note": "..."}].
-- A student with no status given keeps any earlier mark. Only students of the lecture are accepted.
create or replace function public.save_lecture_attendance(p_lecture uuid, p_marks jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare lt record; saved integer := 0; m jsonb; app uuid; st text; nt text;
begin
  select * into lt from public.lectures where id = p_lecture;
  if not found then raise exception 'Lecture not found.' using errcode = 'P0002'; end if;
  if not public.can_teach_course(lt.course_code) then
    raise exception 'Only the course tutor or academic staff can mark this register.' using errcode = '42501';
  end if;
  if lt.held_at::date > current_date then
    raise exception 'Attendance can be marked on or after the lecture date.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 1000 then
    raise exception 'Send a list of up to 1000 marks.' using errcode = '22023';
  end if;
  for m in select * from jsonb_array_elements(p_marks) loop
    begin app := (m->>'application_id')::uuid; exception when others then
      raise exception 'A student reference is not valid.' using errcode = '22023'; end;
    st := m->>'status';
    if st is null or st = '' then continue; end if;
    if st not in ('present', 'late', 'absent', 'excused') then
      raise exception 'Unknown attendance mark: %', st using errcode = '22023';
    end if;
    if app not in (select public.lecture_student_ids(p_lecture)) then
      raise exception 'A student is not enrolled for this lecture.' using errcode = '42501';
    end if;
    nt := nullif(left(trim(coalesce(m->>'note', '')), 300), '');
    insert into public.lecture_attendance(lecture_id, application_id, status, note, marked_by, marked_at)
      values (p_lecture, app, st, nt, auth.uid(), now())
    on conflict (lecture_id, application_id) do update
      set status = excluded.status, note = excluded.note, marked_by = excluded.marked_by, marked_at = now()
      where public.lecture_attendance.status is distinct from excluded.status
         or public.lecture_attendance.note is distinct from excluded.note;
    saved := saved + 1;
  end loop;
  insert into public.audit_log(actor, actor_name, action, target, note)
  select auth.uid(), coalesce(s.full_name, 'Tutor'), 'attendance_marked', p_lecture::text, saved || ' student(s): ' || coalesce(lt.title, '')
  from (select 1) one left join public.staff s on s.id = auth.uid();
  return saved;
end $$;
revoke all on function public.save_lecture_attendance(uuid, jsonb) from public, anon;
grant execute on function public.save_lecture_attendance(uuid, jsonb) to authenticated;

-- Course report for staff: one row per student with counts and percentage.
-- Percentage = (present + late) / (marked lectures that were not excused).
create or replace function public.attendance_report(p_course text, p_intake uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (has_role('administrator', 'academic', 'registrar', 'operations', 'viewer') or public.can_teach_course(p_course)) then
    raise exception 'You do not have access to attendance reports.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'lectures', (select count(*) from public.lectures lt
                 where lt.course_code = p_course and lt.held_at::date <= current_date
                   and (p_intake is null or lt.intake_id is null or lt.intake_id = p_intake)),
    'students', coalesce((
      select jsonb_agg(x order by x.name) from (
        select ap.id application_id, ap.student_id, i.label intake_label,
          coalesce(nullif(trim(coalesce(ap.form_data->>'surname', '') || ' ' || coalesce(ap.form_data->>'firstName', '')), ''), pr.full_name, 'Student') name,
          count(la.*) filter (where la.status = 'present') present,
          count(la.*) filter (where la.status = 'late') late,
          count(la.*) filter (where la.status = 'absent') absent,
          count(la.*) filter (where la.status = 'excused') excused,
          case when count(la.*) filter (where la.status <> 'excused') = 0 then null
               else round(100.0 * count(la.*) filter (where la.status in ('present', 'late'))
                          / count(la.*) filter (where la.status <> 'excused')) end percent
        from public.applications ap
        join public.application_courses ac on ac.application_id = ap.id and ac.course_code = p_course and not ac.deferred
        join public.intakes i on i.id = ap.intake_id
        left join public.profiles pr on pr.id = ap.user_id
        left join public.lectures lt on lt.course_code = p_course and (lt.intake_id is null or lt.intake_id = ap.intake_id)
        left join public.lecture_attendance la on la.lecture_id = lt.id and la.application_id = ap.id
        where ap.admission_decision = 'approved' and (p_intake is null or ap.intake_id = p_intake)
        group by ap.id, ap.student_id, i.label, pr.full_name, ap.form_data
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.attendance_report(text, uuid) from public, anon;
grant execute on function public.attendance_report(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Course materials library
-- ---------------------------------------------------------------------------------------------
create table if not exists public.course_materials (
  id uuid primary key default gen_random_uuid(),
  course_code text not null references public.courses on delete cascade,
  intake_id uuid references public.intakes on delete set null,
  title text not null check (char_length(trim(title)) between 2 and 160),
  description text check (description is null or char_length(description) <= 1000),
  file_path text not null unique,
  file_name text not null check (char_length(file_name) <= 200),
  file_size integer check (file_size is null or file_size between 0 and 10485760),
  mime_type text,
  uploaded_by uuid references auth.users on delete set null,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists course_materials_course_idx on public.course_materials(course_code, created_at desc);
alter table public.course_materials enable row level security;
drop policy if exists cm_teach_read on public.course_materials;
create policy cm_teach_read on public.course_materials for select
  using (public.can_teach_course(course_code) or has_role('registrar', 'operations', 'viewer'));
revoke all on public.course_materials from anon, authenticated;
grant select on public.course_materials to authenticated;

-- Publish a material whose file the caller has just uploaded to materials/<their user id>/...
create or replace function public.add_course_material(p_course text, p_intake uuid, p_title text, p_description text,
  p_file_path text, p_file_name text, p_file_size integer, p_mime text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if not public.can_teach_course(p_course) then
    raise exception 'Only the course tutor or academic staff can publish materials for this course.' using errcode = '42501';
  end if;
  if split_part(coalesce(p_file_path, ''), '/', 1) <> auth.uid()::text then
    raise exception 'Upload the file to your own materials folder first.' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'materials' and o.name = p_file_path) then
    raise exception 'The uploaded file was not found. Please upload it again.' using errcode = 'P0002';
  end if;
  insert into public.course_materials(course_code, intake_id, title, description, file_path, file_name, file_size, mime_type, uploaded_by, uploaded_by_name)
  values (p_course, p_intake, trim(p_title), nullif(trim(coalesce(p_description, '')), ''), p_file_path,
          left(coalesce(nullif(trim(p_file_name), ''), 'file'), 200), p_file_size, left(p_mime, 120), auth.uid(),
          (select full_name from public.staff where id = auth.uid()))
  returning id into new_id;
  insert into public.audit_log(actor, actor_name, action, target, note)
  select auth.uid(), s.full_name, 'course_material_added', new_id::text, p_course || ': ' || trim(p_title)
  from public.staff s where s.id = auth.uid();
  return new_id;
end $$;
revoke all on function public.add_course_material(text, uuid, text, text, text, text, integer, text) from public, anon;
grant execute on function public.add_course_material(text, uuid, text, text, text, text, integer, text) to authenticated;

-- Remove a material (the person who published it, or administrators / academic staff).
-- Returns the file path so the page can delete the stored file.
create or replace function public.remove_course_material(p_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare m record;
begin
  select * into m from public.course_materials where id = p_id;
  if not found then raise exception 'Material not found.' using errcode = 'P0002'; end if;
  if not (m.uploaded_by = auth.uid() and public.can_teach_course(m.course_code)) and not has_role('administrator', 'academic') then
    raise exception 'Only the person who published this material, or academic staff, can remove it.' using errcode = '42501';
  end if;
  delete from public.course_materials where id = p_id;
  insert into public.audit_log(actor, actor_name, action, target, note)
  select auth.uid(), s.full_name, 'course_material_removed', p_id::text, m.course_code || ': ' || m.title
  from public.staff s where s.id = auth.uid();
  return m.file_path;
end $$;
revoke all on function public.remove_course_material(uuid) from public, anon;
grant execute on function public.remove_course_material(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Student view: attendance per course and materials for their courses
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_learning()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  return jsonb_build_object(
    'attendance', coalesce((
      select jsonb_agg(x order by x.course_name) from (
        select c.code course_code, c.name course_name, c.category course_category,
          count(distinct lt.id) filter (where lt.held_at::date <= current_date) lectures_held,
          count(la.*) filter (where la.status = 'present') present,
          count(la.*) filter (where la.status = 'late') late,
          count(la.*) filter (where la.status = 'absent') absent,
          count(la.*) filter (where la.status = 'excused') excused,
          case when count(la.*) filter (where la.status <> 'excused') = 0 then null
               else round(100.0 * count(la.*) filter (where la.status in ('present', 'late'))
                          / count(la.*) filter (where la.status <> 'excused')) end percent,
          coalesce((select jsonb_agg(r order by r.held_at desc) from (
              select l2.title, l2.held_at, a2.status, a2.note
              from public.lectures l2
              join public.lecture_attendance a2 on a2.lecture_id = l2.id and a2.application_id = ap.id
              where l2.course_code = c.code
              order by l2.held_at desc limit 12) r), '[]'::jsonb) recent
        from public.applications ap
        join public.application_courses ac on ac.application_id = ap.id and not ac.deferred
        join public.courses c on c.code = ac.course_code
        left join public.lectures lt on lt.course_code = c.code and (lt.intake_id is null or lt.intake_id = ap.intake_id)
        left join public.lecture_attendance la on la.lecture_id = lt.id and la.application_id = ap.id
        where ap.user_id = uid and ap.admission_decision = 'approved'
        group by ap.id, c.code, c.name, c.category
      ) x), '[]'::jsonb),
    'materials', coalesce((
      select jsonb_agg(x order by x.course_name, x.created_at desc) from (
        select distinct on (m.id) m.id, m.course_code, c.name course_name, c.category course_category, m.title, m.description,
          m.file_path, m.file_name, m.file_size, m.mime_type, m.uploaded_by_name, m.created_at
        from public.course_materials m
        join public.courses c on c.code = m.course_code
        join public.application_courses ac on ac.course_code = m.course_code and not ac.deferred
        join public.applications ap on ap.id = ac.application_id and ap.user_id = uid and ap.admission_decision = 'approved'
        where m.intake_id is null or m.intake_id = ap.intake_id
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.my_learning() from public, anon;
grant execute on function public.my_learning() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. File access: the existing check (used by the mat_read Storage policy) now also covers the
--    materials library. Same rules: academic staff, the uploading tutor, and admitted students.
-- ---------------------------------------------------------------------------------------------
create or replace function public.can_read_course_material(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and (
    has_role('administrator','academic')
    or (has_role('tutor') and split_part(coalesce(p_object_name,''),'/',1)=auth.uid()::text)
    or exists (
      select 1
      from public.lectures lt
      join public.applications ap on ap.user_id=auth.uid() and ap.admission_decision='approved'
      join public.application_courses ac on ac.application_id=ap.id and ac.course_code=lt.course_code and not ac.deferred
      where lt.material_path=p_object_name and (lt.intake_id is null or lt.intake_id=ap.intake_id)
    )
    or exists (
      select 1
      from public.course_materials m
      where m.file_path=p_object_name and public.can_teach_course(m.course_code)
    )
    or exists (
      select 1
      from public.course_materials m
      join public.applications ap on ap.user_id=auth.uid() and ap.admission_decision='approved'
      join public.application_courses ac on ac.application_id=ap.id and ac.course_code=m.course_code and not ac.deferred
      where m.file_path=p_object_name and (m.intake_id is null or m.intake_id=ap.intake_id)
    )
  );
$$;
revoke all on function public.can_read_course_material(text) from public, anon;
grant execute on function public.can_read_course_material(text) to authenticated;

-- Tutors may delete files in their own materials folder (used when a material is removed).
drop policy if exists mat_delete on storage.objects;
create policy mat_delete on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text);
