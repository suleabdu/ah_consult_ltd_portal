-- 086_exam_candidate_remove_and_search.sql
-- 1. Removing a candidate removes them completely from that exam.
--    portal_exam_remove_candidate deletes the candidate together with every attempt (answers,
--    scores, supervision warnings, retake history) and returns the paths of their uploaded
--    documents so the caller removes those files from storage. Sign-in stops working at once
--    because sign-in only ever matches candidate records. If the candidate's student record
--    was created only for this exam (exam registration, still unpaid, no admission decision,
--    not used by any other exam), that record and its reserved student ID are removed too.
--    The audit entry records that a removal happened, by whom and why; it holds no name or
--    email. Who may remove:
--      - before publishing, with no attempts: anyone who manages the exam;
--      - after publishing, or once the candidate has started: an administrator only, with a
--        reason (at least 5 characters).
-- 2. portal_exam_candidate_search finds registered students and past candidates to add to an
--    exam: searched on the server (name, email or ID), at most 20 at a time, students on the
--    exam's course first, people already on the exam left out. This keeps adding candidates
--    fast however many students or exams there are.

-- ---------- candidate guard: allow the governed removal ----------
create or replace function public.portal_exam_candidates_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Only portal_exam_remove_candidate (which checks the caller and the reason) may delete a
  -- candidate who has started; it marks the transaction for this one delete.
  if tg_op = 'DELETE' and current_setting('ahct.portal_exam_remove', true) = 'on' then return old; end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (new.exam_id is distinct from old.exam_id or lower(trim(new.email)) is distinct from old.email
       or trim(regexp_replace(new.full_name, '\s+', ' ', 'g')) is distinct from old.full_name or trim(new.candidate_ref) is distinct from old.candidate_ref)) then
    if exists (select 1 from public.portal_exam_attempts a where a.candidate_id = old.id) then
      raise exception 'This candidate has already started the exam and cannot be changed or removed.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := lower(trim(new.email)); new.full_name := trim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
  new.candidate_ref := trim(new.candidate_ref);
  return new;
end $$;
revoke all on function public.portal_exam_candidates_guard() from public, anon, authenticated;

-- ---------- governed, complete removal ----------
create or replace function public.portal_exam_remove_candidate(p_candidate uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.portal_exam_candidates%rowtype; e public.portal_exams%rowtype; n_attempts integer;
  docs jsonb; reason text := nullif(trim(coalesce(p_reason, '')), ''); who text; app_id uuid; app_removed boolean := false;
begin
  select * into c from public.portal_exam_candidates where id = p_candidate for update;
  if not found then raise exception 'This candidate has already been removed.'; end if;
  select * into e from public.portal_exams where id = c.exam_id;
  if not public.portal_exam_can_manage(c.exam_id) then raise exception 'You cannot change the candidates of this exam.'; end if;
  select count(*) into n_attempts from public.portal_exam_attempts where candidate_id = c.id;
  if (n_attempts > 0 or e.status <> 'draft') and not public.is_admin() then
    raise exception 'This exam has been published or the candidate has started it. Only an administrator can remove the candidate. Contact an administrator.';
  end if;
  if n_attempts > 0 and (reason is null or length(reason) < 5) then
    raise exception 'Give a reason (at least 5 characters) for removing a candidate who has started the exam.';
  end if;
  if exists (select 1 from public.portal_exam_attempts where candidate_id = c.id and status = 'in_progress' and (deadline_at is null or deadline_at > now())) then
    raise exception 'This candidate is sitting the exam right now. Remove them after their attempt has ended.';
  end if;
  select coalesce(jsonb_agg(document_path), '[]'::jsonb) into docs
  from public.portal_exam_attempts where candidate_id = c.id and document_path is not null;

  -- The student record created only for this exam (migration 081), if nothing else uses it.
  if c.user_id is not null then
    select ap.id into app_id from public.applications ap
    where ap.user_id = c.user_id and ap.form_data->>'source' = 'exam_portal_registration'
      and ap.form_data->>'registeredForExam' = c.exam_id::text and ap.status = 'pending_payment'
      and coalesce(ap.admission_decision, 'pending') = 'pending'
      and not exists (select 1 from public.portal_exam_candidates o where o.user_id = c.user_id and o.id <> c.id)
    limit 1;
  end if;

  perform set_config('ahct.portal_exam_remove', 'on', true);
  delete from public.portal_exam_candidates where id = c.id;   -- attempts follow (on delete cascade)
  perform set_config('ahct.portal_exam_remove', 'off', true);

  if app_id is not null then
    begin
      delete from public.student_id_reservations where application_id = app_id;
      delete from public.application_courses where application_id = app_id;
      delete from public.applications where id = app_id;
      app_removed := true;
    exception when others then
      app_removed := false;   -- something else now depends on the record: keep it
    end;
  end if;

  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'exam_candidate.removed', c.exam_id::text,
    'Candidate removed from exam' || case when n_attempts > 0 then ' with ' || n_attempts || ' attempt(s) and their records' else '' end
    || case when app_removed then '; unused exam-only student record removed' else '' end
    || coalesce('. Reason: ' || reason, ''));
  return jsonb_build_object('removed', true, 'attempts_removed', n_attempts, 'documents', docs, 'student_record_removed', app_removed);
end $$;
revoke all on function public.portal_exam_remove_candidate(uuid, text) from public, anon;
grant execute on function public.portal_exam_remove_candidate(uuid, text) to authenticated;

-- Administrators may delete exam submission files (used after a complete removal).
drop policy if exists exam_submissions_admin_delete on storage.objects;
create policy exam_submissions_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'exam-submissions' and public.is_admin());

-- ---------- find students and past candidates to add ----------
create or replace function public.portal_exam_candidate_search(p_exam uuid, p_query text, p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; q text := lower(trim(coalesce(p_query, ''))); lim integer := least(greatest(coalesce(p_limit, 20), 1), 50); out jsonb;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot add candidates to this exam.'; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  select * into e from public.portal_exams where id = p_exam;
  with students as (
    select distinct on (lower(coalesce(p.email, ap.form_data->>'email')))
      trim(coalesce(nullif(p.full_name, ''), concat_ws(' ', ap.form_data->>'firstName', ap.form_data->>'surname'))) as name,
      lower(coalesce(p.email, ap.form_data->>'email')) as email, ap.student_id as ref, 'student'::text as source,
      exists (select 1 from public.application_courses ac where ac.application_id = ap.id and ac.course_code = e.course_code) as on_course,
      (select string_agg(ac.course_code, ', ') from public.application_courses ac where ac.application_id = ap.id) as detail
    from public.applications ap left join public.profiles p on p.id = ap.user_id
    where ap.student_id is not null and coalesce(p.email, ap.form_data->>'email') is not null
      and (lower(ap.student_id) like '%' || q || '%' or lower(coalesce(p.email, ap.form_data->>'email')) like '%' || q || '%'
        or lower(coalesce(p.full_name, concat_ws(' ', ap.form_data->>'firstName', ap.form_data->>'surname'))) like '%' || q || '%')
    order by lower(coalesce(p.email, ap.form_data->>'email')), ap.created_at desc
  ), past as (
    select distinct on (c.email) c.full_name as name, c.email, c.candidate_ref as ref, 'candidate'::text as source,
      false as on_course, x.title as detail
    from public.portal_exam_candidates c join public.portal_exams x on x.id = c.exam_id
    where c.exam_id <> p_exam and public.portal_exam_can_manage(c.exam_id)
      and (lower(c.full_name) like '%' || q || '%' or c.email like '%' || q || '%' or lower(c.candidate_ref) like '%' || q || '%')
    order by c.email, c.created_at desc
  ), merged as (
    select * from students
    union all
    select * from past where past.email not in (select s.email from students s)
  )
  select coalesce(jsonb_agg(to_jsonb(m) order by m.on_course desc, (m.source = 'student') desc, m.name), '[]'::jsonb) into out
  from (select * from merged
        where merged.email not in (select k.email from public.portal_exam_candidates k where k.exam_id = p_exam)
        order by merged.on_course desc, (merged.source = 'student') desc, merged.name limit lim) m;
  return out;
end $$;
revoke all on function public.portal_exam_candidate_search(uuid, text, integer) from public, anon;
grant execute on function public.portal_exam_candidate_search(uuid, text, integer) to authenticated;
