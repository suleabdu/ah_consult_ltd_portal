-- 084: Published exams are administrator-only.
--
-- Before publishing, tutors (and coordinators) set up the exam: details, questions and
-- candidates. Once an exam is published (or closed), only an administrator (staff role
-- 'administrator') can change its settings, status, questions or candidates, or delete it.
-- Everyone who manages the exam can still see submissions, mark them and publish results.
-- Background work (no signed-in user: cron, service role, migrations) is not affected, and
-- automatic student-record links on candidates (user_id, application_id, student_id,
-- enrolment) keep updating.

create or replace function public.portal_exam_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := coalesce((select full_name from public.staff where id = new.created_by), new.created_by_name);
    new.status := 'draft'; new.published_at := null; new.results_published_at := null; new.results_published_by := null;
  else
    new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
    if new.status is distinct from old.status and coalesce(current_setting('ahct.portal_exam_status', true), '') <> 'on' then
      new.status := old.status; new.published_at := old.published_at;
    end if;
    if (new.results_published_at is distinct from old.results_published_at or new.results_published_by is distinct from old.results_published_by)
       and coalesce(current_setting('ahct.portal_exam_results', true), '') <> 'on' then
      new.results_published_at := old.results_published_at; new.results_published_by := old.results_published_by;
    end if;
    -- Published (or closed) exams belong to administrators: tutors and coordinators can still
    -- mark and publish results, but every other change goes through an administrator.
    if old.status <> 'draft' and auth.uid() is not null and not public.is_admin() then
      if new.status is distinct from old.status then
        raise exception 'This exam has been published. Only an administrator can close, reopen or return it to draft. Contact an administrator.';
      end if;
      if (to_jsonb(new) - array['updated_at','status','published_at','results_published_at','results_published_by'])
         is distinct from (to_jsonb(old) - array['updated_at','status','published_at','results_published_at','results_published_by']) then
        raise exception 'This exam has been published. Only an administrator can change its settings now. Contact an administrator to correct anything.';
      end if;
    end if;
    if exists (select 1 from public.portal_exam_attempts a where a.exam_id = old.id) and
       ((new.duration_minutes is distinct from old.duration_minutes
          and not (coalesce(current_setting('ahct.portal_exam_time', true), '') = 'on' and new.duration_minutes > old.duration_minutes))
        or new.shuffle_questions is distinct from old.shuffle_questions
        or new.proctoring_enabled is distinct from old.proctoring_enabled or new.require_camera is distinct from old.require_camera
        or new.max_warnings is distinct from old.max_warnings) then
      raise exception 'The time allowed and exam supervision rules cannot change after candidates have started this exam.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.portal_exam_published_children_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare st text; ex uuid := case when tg_op = 'DELETE' then old.exam_id else new.exam_id end;
begin
  if auth.uid() is null or public.is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select status into st from public.portal_exams where id = ex;
  if st is null or st = 'draft' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'portal_exam_candidates' and tg_op = 'UPDATE'
     and (new.exam_id, new.full_name, new.email, new.candidate_ref, new.extra_attempts)
         is not distinct from (old.exam_id, old.full_name, old.email, old.candidate_ref, old.extra_attempts) then
    return new;  -- automatic student-record links
  end if;
  raise exception 'This exam has been published. Only an administrator can change its % now. Contact an administrator to correct anything.',
    case when tg_table_name = 'portal_exam_questions' then 'questions' else 'candidates' end;
end $$;
revoke all on function public.portal_exam_published_children_guard() from public, anon;

drop trigger if exists portal_exam_candidates_published on public.portal_exam_candidates;
create trigger portal_exam_candidates_published before insert or update or delete on public.portal_exam_candidates
  for each row execute function public.portal_exam_published_children_guard();
drop trigger if exists portal_exam_questions_published on public.portal_exam_questions;
create trigger portal_exam_questions_published before insert or update or delete on public.portal_exam_questions
  for each row execute function public.portal_exam_published_children_guard();

create or replace function public.portal_exam_published_delete_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.status <> 'draft' and auth.uid() is not null and not public.is_admin() then
    raise exception 'This exam has been published. Only an administrator can delete it. Contact an administrator.';
  end if;
  return old;
end $$;
revoke all on function public.portal_exam_published_delete_guard() from public, anon;
drop trigger if exists portal_exams_published_delete on public.portal_exams;
create trigger portal_exams_published_delete before delete on public.portal_exams
  for each row execute function public.portal_exam_published_delete_guard();
