-- 090_student_hub_catalogue.sql
-- Student Hub course catalogue, course details, How to apply page and student temporary passwords.
--
-- 1. Visitors could not read published courses. The single read rule on public.courses called
--    public.can_read('courses'), which the anon role may not execute, so every visitor query failed
--    with "permission denied for function can_read". The rule is split: visitors read published,
--    active courses; signed-in staff with course read permission read every course.
-- 2. Courses and packages carry structured course details (overview, expectations, modes,
--    curriculum, assessment, fees and progression) and an optional downloadable course document.
--    Staff with course write permission save them through course_details_save / package_details_save.
-- 3. A public How to apply page reads public.public_pages; staff with course write permission edit it.
-- 4. Students see their published Exam Portal results only after signing in (my_exam_results).
-- 5. Students created by the training office (bulk import, exam registration, internal registration)
--    receive the temporary password 12345678 and must replace it at first sign-in. Existing such
--    accounts that have never been signed in to are given that temporary password now.

-- ---------- 1. course visibility ----------
drop policy if exists read_courses on public.courses;
drop policy if exists read_courses_public on public.courses;
drop policy if exists read_courses_staff on public.courses;
create policy read_courses_public on public.courses for select to anon, authenticated
  using (workflow_status = 'published' and is_active);
create policy read_courses_staff on public.courses for select to authenticated
  using (public.can_read('courses'));

-- ---------- 2. course details ----------
alter table public.courses add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.courses add column if not exists details_document_path text;
alter table public.courses add column if not exists details_document_name text;
alter table public.courses add column if not exists details_updated_at timestamptz;
alter table public.courses add column if not exists details_updated_by text;
alter table public.packages add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.packages add column if not exists details_document_path text;
alter table public.packages add column if not exists details_document_name text;
alter table public.packages add column if not exists details_updated_at timestamptz;
alter table public.packages add column if not exists details_updated_by text;

-- Only known sections are stored; each is plain text (max 6000 characters).
create or replace function public.course_details_clean(p jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(k, left(trim(p->>k), 6000)), '{}'::jsonb)
  from unnest(array['overview','duration','expectations','requirements','how_to_apply','steps','teaching_mode',
                    'learning_mode','curriculum','assignments','exam_requirements','fees','progression','certificate']) k
  where jsonb_typeof(p->k) = 'string' and length(trim(p->>k)) > 0
$$;

create or replace function public.course_details_editor()
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare who text;
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  if not (public.is_admin() or public.can_write('courses')) then
    raise exception 'You do not have permission to update course information.';
  end if;
  select full_name into who from public.staff where id = auth.uid();
  return coalesce(who, 'Staff');
end $$;
revoke all on function public.course_details_editor() from public, anon;
grant execute on function public.course_details_editor() to authenticated;

create or replace function public.course_details_save(p_codes text[], p_details jsonb, p_document_path text, p_document_name text, p_keep_document boolean default true)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := public.course_details_editor(); n integer; clean jsonb := public.course_details_clean(coalesce(p_details, '{}'::jsonb));
begin
  if p_codes is null or cardinality(p_codes) = 0 or cardinality(p_codes) > 12 then raise exception 'Choose the course to update.'; end if;
  if p_document_path is not null and p_document_path !~ '^course-docs/[A-Za-z0-9/_.-]{3,200}$' then raise exception 'The course document could not be attached.'; end if;
  update public.courses set details = clean,
    details_document_path = case when p_document_path is not null then p_document_path when p_keep_document then details_document_path end,
    details_document_name = case when p_document_path is not null then left(coalesce(p_document_name, 'Course document'), 160) when p_keep_document then details_document_name end,
    details_updated_at = now(), details_updated_by = who
  where code = any(p_codes);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'That course was not found.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), who, 'course.details_updated', array_to_string(p_codes, ','), 'Course details updated (' || n || ' course record' || case when n = 1 then '' else 's' end || ')');
  return n;
end $$;
revoke all on function public.course_details_save(text[], jsonb, text, text, boolean) from public, anon;
grant execute on function public.course_details_save(text[], jsonb, text, text, boolean) to authenticated;

create or replace function public.package_details_save(p_code text, p_details jsonb, p_document_path text, p_document_name text, p_keep_document boolean default true)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := public.course_details_editor(); n integer;
begin
  if p_document_path is not null and p_document_path !~ '^course-docs/[A-Za-z0-9/_.-]{3,200}$' then raise exception 'The course document could not be attached.'; end if;
  update public.packages set details = public.course_details_clean(coalesce(p_details, '{}'::jsonb)),
    details_document_path = case when p_document_path is not null then p_document_path when p_keep_document then details_document_path end,
    details_document_name = case when p_document_path is not null then left(coalesce(p_document_name, 'Package document'), 160) when p_keep_document then details_document_name end,
    details_updated_at = now(), details_updated_by = who
  where code = p_code;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'That package was not found.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), who, 'package.details_updated', p_code, 'Full Package details updated');
  return n;
end $$;
revoke all on function public.package_details_save(text, jsonb, text, text, boolean) from public, anon;
grant execute on function public.package_details_save(text, jsonb, text, text, boolean) to authenticated;

-- Course documents (brochures and outlines) are public downloads, written only by course editors.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('course-documents', 'course-documents', true, 10485760,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/markdown'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists course_docs_insert on storage.objects;
create policy course_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'course-documents' and (storage.foldername(name))[1] = 'course-docs' and (public.is_admin() or public.can_write('courses')));
drop policy if exists course_docs_update on storage.objects;
create policy course_docs_update on storage.objects for update to authenticated
  using (bucket_id = 'course-documents' and (public.is_admin() or public.can_write('courses')))
  with check (bucket_id = 'course-documents' and (storage.foldername(name))[1] = 'course-docs' and (public.is_admin() or public.can_write('courses')));
drop policy if exists course_docs_delete on storage.objects;
create policy course_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'course-documents' and (public.is_admin() or public.can_write('courses')));

-- ---------- 3. How to apply page ----------
create table if not exists public.public_pages (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.public_pages enable row level security;
drop policy if exists public_pages_read on public.public_pages;
create policy public_pages_read on public.public_pages for select to anon, authenticated using (true);
revoke insert, update, delete on public.public_pages from anon, authenticated;
grant select on public.public_pages to anon, authenticated;

create or replace function public.public_page_save(p_slug text, p_content jsonb)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := public.course_details_editor(); steps jsonb; clean jsonb;
begin
  if p_slug is distinct from 'how-to-apply' then raise exception 'Only the How to apply page can be edited here.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title', left(trim(s->>'title'), 120), 'body', left(trim(coalesce(s->>'body', '')), 2000))), '[]'::jsonb)
    into steps
  from (select s from jsonb_array_elements(case when jsonb_typeof(p_content->'steps') = 'array' then p_content->'steps' else '[]'::jsonb end) s limit 15) x
  where length(trim(coalesce(s->>'title', ''))) > 0;
  clean := jsonb_build_object(
    'title', left(trim(coalesce(p_content->>'title', 'How to apply')), 120),
    'intro', left(trim(coalesce(p_content->>'intro', '')), 2000),
    'steps', steps,
    'requirements', left(trim(coalesce(p_content->>'requirements', '')), 4000),
    'payment', left(trim(coalesce(p_content->>'payment', '')), 4000),
    'progression', left(trim(coalesce(p_content->>'progression', '')), 4000),
    'help', left(trim(coalesce(p_content->>'help', '')), 2000));
  insert into public.public_pages(slug, content, updated_at, updated_by) values (p_slug, clean, now(), who)
  on conflict (slug) do update set content = excluded.content, updated_at = now(), updated_by = who;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), who, 'public_page.updated', p_slug, 'How to apply page updated');
  return now();
end $$;
revoke all on function public.public_page_save(text, jsonb) from public, anon;
grant execute on function public.public_page_save(text, jsonb) to authenticated;

-- ---------- 4. results after sign-in ----------
create or replace function public.my_exam_results()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_email text; r record; x jsonb; sets jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in to view your results.'; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then return jsonb_build_object('sets', sets); end if;
  for r in select distinct c.candidate_ref from public.portal_exam_candidates c
           where c.email = v_email and c.candidate_ref is not null loop
    x := public.portal_exam_results(v_email, r.candidate_ref);
    if x is not null then sets := sets || jsonb_build_array(x); end if;
  end loop;
  return jsonb_build_object('sets', sets, 'institution', public.portal_exam_slip_identity() - 'logo_path' - 'logo_mime');
end $$;
revoke all on function public.my_exam_results() from public, anon;
grant execute on function public.my_exam_results() to authenticated;

-- ---------- 5. temporary passwords for office-created student accounts ----------
-- Sets the shared first password directly (bcrypt), so Auth password-strength rules for
-- self-chosen passwords do not block it. The person must replace it at first sign-in.
create or replace function public.student_set_temporary_password(p_user uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if exists (select 1 from public.staff where id = p_user) then raise exception 'Staff accounts cannot receive a student temporary password.'; end if;
  update auth.users
     set encrypted_password = extensions.crypt('12345678', extensions.gen_salt('bf', 10)),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('must_change_password', true, 'temporary_password_set_at', now()),
         updated_at = now()
   where id = p_user and last_sign_in_at is null;
end $$;
revoke all on function public.student_set_temporary_password(uuid) from public, anon, authenticated;
grant execute on function public.student_set_temporary_password(uuid) to service_role;

do $$
declare u record; n integer := 0;
begin
  for u in select id from auth.users au
           where au.last_sign_in_at is null
             and not exists (select 1 from public.staff s where s.id = au.id)
             and (au.raw_user_meta_data->>'created_from' in ('exam_portal', 'internal_registration')
                  or au.raw_user_meta_data->>'manual_import' = 'true'
                  or exists (select 1 from public.student_account_activations x where x.user_id = au.id)) loop
    perform public.student_set_temporary_password(u.id);
    n := n + 1;
  end loop;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (null, 'System', 'student.temporary_passwords', 'auth.users', n || ' office-created student account(s) given the temporary first password');
end $$;
