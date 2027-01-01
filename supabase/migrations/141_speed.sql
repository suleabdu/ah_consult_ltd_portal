-- V20.46: the same answers, sooner.
-- 1. Access rules ask "who is this, and what may they do?" once for a question instead of once for every row.
--    Nobody gains or loses anything: only the calls that do not depend on the row are wrapped, as they stand.
do $$
declare p record; u text; c text; old_path text := current_setting('search_path');
  calls constant text := '(?<!SELECT )(auth\.uid\(\)|(?<![a-z_.])(?:public\.)?(?:is_admin|staff_role|portal_exam_staff|portal_exam_coordinator)\(\)|(?<![a-z_.])(?:public\.)?(?:can_read|can_write)\(''[a-z_]+''::text\))';
begin
  perform set_config('search_path', 'public, pg_temp', true);
  for p in select tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    u := regexp_replace(p.qual, calls, '(select \1)', 'g'); c := regexp_replace(p.with_check, calls, '(select \1)', 'g');
    if u is distinct from p.qual or c is distinct from p.with_check then
      execute format('alter policy %I on public.%I', p.policyname, p.tablename) || coalesce(' using (' || u || ')', '') || coalesce(' with check (' || c || ')', '');
    end if;
  end loop;
  perform set_config('search_path', old_path, true);
end $$;

-- 2. Lookups that grow with every student and had no index.
create index if not exists applications_intake_idx on public.applications(intake_id);
create index if not exists application_courses_course_idx on public.application_courses(course_code);
create index if not exists course_additions_application_idx on public.course_additions(application_id);
create index if not exists deferments_application_idx on public.deferments(application_id);
create index if not exists exam_results_course_idx on public.exam_results(course_code);
create index if not exists portal_exam_candidates_application_idx on public.portal_exam_candidates(application_id);
create index if not exists student_documents_application_idx on public.student_documents(application_id);
create index if not exists submissions_application_idx on public.submissions(application_id);
create index if not exists assignments_lecturer_idx on public.assignments(lecturer_id);
create index if not exists lectures_lecturer_idx on public.lectures(lecturer_id);
create index if not exists exams_lecturer_idx on public.exams(lecturer_id);

-- 3. The five-minute health check read the whole history of scheduled jobs to find the last hour's failures. It now
--    reads the newest runs only (an hour holds about 200). Everything else in the check is unchanged.
do $$
declare def text := pg_get_functiondef('public.system_alert_scan()'::regprocedure); was constant text := 'where d.status = ''''failed'''' and d.start_time';
begin
  if position('max(runid)' in def) > 0 then return; end if;
  if position(was in def) = 0 then raise exception 'system_alert_scan is not as expected'; end if;
  execute replace(def, was, 'where d.runid > (select max(runid) - 3000 from cron.job_run_details) and d.status = ''''failed'''' and d.start_time');
end $$;

-- 4. Gallery photographs no longer use the live channel: pages ask for them when they open.
do $$ begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'gallery_items') then
    alter publication supabase_realtime drop table public.gallery_items;
  end if;
end $$;
