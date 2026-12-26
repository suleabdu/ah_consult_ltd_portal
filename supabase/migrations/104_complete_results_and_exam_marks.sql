-- V20.14: a student sees marks only when the full result is complete: Attendance, CA and Exams entered and published
-- for every course they are enrolled on. Until then they see which parts are recorded, never a mark. The Exam Portal shows no marks at all.
-- Marked Exam Portal exams fill the Exams part (out of 30) of the course result by themselves. Marks may be entered in parts,
-- but an incomplete result can never be published. Documents carry the Student Hub letterhead.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. a course result may be entered in parts ----------
alter table public.exam_results drop column band, drop column total;
alter table public.exam_results alter column attendance drop not null, alter column attendance drop default,
  alter column ca drop not null, alter column ca drop default, alter column exams drop not null, alter column exams drop default,
  add column if not exists exams_source text not null default 'manual' constraint exam_results_exams_source_check check (exams_source in ('manual','exam_portal'));
comment on column public.exam_results.exams_source is 'exam_portal: the Exams mark was worked out from marked Exam Portal exams and follows them until the result is published. manual: typed or uploaded by staff.';
-- An incomplete result has no total and no grade.
alter table public.exam_results add column total integer generated always as (
  case when grading_model = 'needs_review' then null
    when grading_model = 'legacy_ca_exam_obj_prac' then coalesce(legacy_ca, ca, 0) + coalesce(exam_obj, 0) + coalesce(exam_prac, 0)
    else attendance + ca + exams end) stored;
alter table public.exam_results add column band text generated always as (
  case when grading_model = 'needs_review' then null
    when grading_model = 'legacy_ca_exam_obj_prac' then case when coalesce(legacy_ca, ca, 0) + coalesce(exam_obj, 0) + coalesce(exam_prac, 0) >= 70 then 'Distinction'
      when coalesce(legacy_ca, ca, 0) + coalesce(exam_obj, 0) + coalesce(exam_prac, 0) >= 60 then 'Credit'
      when coalesce(legacy_ca, ca, 0) + coalesce(exam_obj, 0) + coalesce(exam_prac, 0) >= 50 then 'Pass' else 'Fail' end
    when attendance + ca + exams >= 70 then 'Distinction' when attendance + ca + exams >= 60 then 'Credit'
    when attendance + ca + exams >= 50 then 'Pass' when attendance + ca + exams >= 0 then 'Fail' end) stored;
alter table public.exam_results add constraint exam_results_published_complete_check
  check (published_at is null or grading_model <> 'attendance_ca_exams_40_30_30' or (attendance is not null and ca is not null and exams is not null));

-- ---------- 2. is the full result complete? ----------
create or replace function public.application_results_ready(p_application uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.application_courses ac where ac.application_id = p_application and not coalesce(ac.deferred, false))
    and not exists (select 1 from public.application_courses ac
      left join public.exam_results r on r.application_id = ac.application_id and r.course_code = ac.course_code and r.published_at is not null and r.grading_model <> 'needs_review'
      where ac.application_id = p_application and not coalesce(ac.deferred, false) and r.id is null)
$$;
revoke all on function public.application_results_ready(uuid) from public, anon, authenticated;
grant execute on function public.application_results_ready(uuid) to service_role;

-- An exam mark is shown (in the Student Portal only) once the full result it belongs to is complete.
create or replace function public.portal_exam_result_open(p_candidate uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
    join public.applications a on a.admission_decision = 'approved' and (a.id = c.application_id or (c.application_id is null and a.user_id = c.user_id))
    join public.application_courses ac on ac.application_id = a.id and ac.course_code = e.course_code and not coalesce(ac.deferred, false)
    where c.id = p_candidate and public.application_results_ready(a.id))
$$;
revoke all on function public.portal_exam_result_open(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_result_open(uuid) to service_role;

-- ---------- 3. Exam Portal marks fill the Exams part ----------
-- The average percentage of the student's exams for the course, out of 30. Null until every one of them is marked.
create or replace function public.course_exam_mark(p_application uuid, p_course text)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select case when count(*) > 0 and bool_and(done) then round(avg(pct) * 30 / 100)::int end from (
    select coalesce(t.status in ('submitted','graded') and not t.needs_marking and t.final_score is not null and t.max_score > 0, false) as done,
      least(100, greatest(0, t.final_score * 100 / nullif(t.max_score, 0))) as pct
    from public.applications a
    join public.portal_exam_candidates c on c.application_id = a.id or (c.application_id is null and c.user_id = a.user_id)
    join public.portal_exams e on e.id = c.exam_id and e.course_code = p_course and e.status in ('published','closed')
    left join public.portal_exam_attempts t on t.id = public.portal_exam_result_attempt(c.id, false)
    where a.id = p_application) x
$$;
revoke all on function public.course_exam_mark(uuid,text) from public, anon, authenticated;
grant execute on function public.course_exam_mark(uuid,text) to service_role;

-- Never touches a published or locked result, an older grading model, or an Exams mark a person typed.
create or replace function public.course_exam_sync(p_application uuid, p_course text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.exam_results%rowtype; m int;
begin
  if not exists (select 1 from public.applications a join public.application_courses ac on ac.application_id = a.id and ac.course_code = p_course and not coalesce(ac.deferred, false)
    where a.id = p_application and a.admission_decision = 'approved') then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || p_course, 0));
  m := public.course_exam_mark(p_application, p_course);
  select * into r from public.exam_results where application_id = p_application and course_code = p_course for update;
  if r.id is null then
    if m is null then return; end if;
    insert into public.exam_results(application_id, course_code, exams, exams_source, grading_model) values (p_application, p_course, m, 'exam_portal', 'attendance_ca_exams_40_30_30');
  elsif r.published_at is not null or r.locked_at is not null or r.grading_model <> 'attendance_ca_exams_40_30_30'
    or (r.exams is not null and r.exams_source <> 'exam_portal') or (r.exams is not distinct from m) then return;
  elsif m is null and r.attendance is null and r.ca is null then delete from public.exam_results where id = r.id;
  else update public.exam_results set exams = m, exams_source = case when m is null then 'manual' else 'exam_portal' end, updated_at = now(), revision_no = coalesce(revision_no, 1) + 1 where id = r.id;
  end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Exam Portal', 'result_exam_mark_updated', p_application || ':' || p_course,
    'Exams mark from the Exam Portal: ' || coalesce(r.exams::text, 'none') || ' to ' || coalesce(m::text, 'none'));
end $$;
revoke all on function public.course_exam_sync(uuid,text) from public, anon, authenticated;

create or replace function public.course_exam_sync_candidate(p_application uuid, p_user uuid, p_course text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x uuid;
begin
  for x in select a.id from public.applications a join public.application_courses ac on ac.application_id = a.id and ac.course_code = p_course
    where a.id = p_application or (p_application is null and a.user_id = p_user) order by a.id loop
    perform public.course_exam_sync(x, p_course);
  end loop;
end $$;
revoke all on function public.course_exam_sync_candidate(uuid,uuid,text) from public, anon, authenticated;

-- One trigger function for every place a mark, a candidate, an exam or an enrolment changes.
-- A problem here must never stop a student from submitting, so it is reported and the change goes on.
create or replace function public.course_exam_sync_trigger()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; c record; v jsonb;
begin
  begin
    if tg_table_name = 'portal_exam_attempts' then
      for c in select k.application_id, k.user_id, e.course_code from public.portal_exam_candidates k join public.portal_exams e on e.id = k.exam_id where k.id = coalesce(n->>'candidate_id', o->>'candidate_id')::uuid and e.course_code is not null loop
        perform public.course_exam_sync_candidate(c.application_id, c.user_id, c.course_code); end loop;
    elsif tg_table_name = 'portal_exam_candidates' then
      foreach v in array array[o, n] loop
        if v is not null then for c in select e.course_code from public.portal_exams e where e.id = (v->>'exam_id')::uuid and e.course_code is not null loop
          perform public.course_exam_sync_candidate((v->>'application_id')::uuid, (v->>'user_id')::uuid, c.course_code); end loop; end if;
      end loop;
    elsif tg_table_name = 'portal_exams' then
      for c in select k.application_id, k.user_id, z.code from public.portal_exam_candidates k cross join (select distinct u.code from unnest(array[n->>'course_code', o->>'course_code']) u(code) where u.code is not null) z where k.exam_id = (n->>'id')::uuid loop
        perform public.course_exam_sync_candidate(c.application_id, c.user_id, c.code); end loop;
    elsif tg_table_name = 'application_courses' then perform public.course_exam_sync((n->>'application_id')::uuid, n->>'course_code');
    elsif tg_table_name = 'applications' then
      for c in select course_code from public.application_courses where application_id = (n->>'id')::uuid loop perform public.course_exam_sync((n->>'id')::uuid, c.course_code); end loop;
    end if;
  exception when others then raise warning 'course_exam_sync (%): %', tg_table_name, sqlerrm; end;
  return null;
end $$;
revoke all on function public.course_exam_sync_trigger() from public, anon, authenticated;

create trigger course_exam_sync_new after insert or delete on public.portal_exam_attempts for each row execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_mark after update on public.portal_exam_attempts for each row
  when (old.status is distinct from new.status or old.needs_marking is distinct from new.needs_marking or old.final_score is distinct from new.final_score or old.max_score is distinct from new.max_score or old.absent is distinct from new.absent) execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_new after insert or delete on public.portal_exam_candidates for each row execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_link after update on public.portal_exam_candidates for each row
  when (old.application_id is distinct from new.application_id or old.user_id is distinct from new.user_id or old.exam_id is distinct from new.exam_id) execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_exam after update on public.portal_exams for each row
  when (old.status is distinct from new.status or old.course_code is distinct from new.course_code or old.retake_policy is distinct from new.retake_policy) execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_enrol after insert or update of deferred on public.application_courses for each row execute function public.course_exam_sync_trigger();
create trigger course_exam_sync_admit after update of admission_decision on public.applications for each row
  when (new.admission_decision = 'approved' and old.admission_decision is distinct from new.admission_decision) execute function public.course_exam_sync_trigger();

-- ---------- 4. entering marks ----------
-- An empty mark means "not entered yet". An empty Exams mark is filled from the Exam Portal when it can be.
create or replace function public.tutor_save_result(p_application uuid, p_course text, p_attendance int, p_ca int, p_exams int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare old_ public.exam_results%rowtype; who text; portal int; mark int;
begin
  if not has_role('tutor') then raise exception 'Tutors only'; end if;
  if not exists (select 1 from public.lecturers l join public.lecturer_courses lc on lc.lecturer_id = l.id where l.user_id = auth.uid() and l.is_active and lc.course_code = p_course) then raise exception 'You do not teach this course'; end if;
  if not exists (select 1 from public.application_courses where application_id = p_application and course_code = p_course and not deferred) then raise exception 'The student is not actively enrolled in this course'; end if;
  if p_attendance not between 0 and 40 or p_ca not between 0 and 30 or p_exams not between 0 and 30 then raise exception 'Scores must be Attendance 0-40, CA 0-30 and Exams 0-30.'; end if;
  if num_nonnulls(p_attendance, p_ca, p_exams) = 0 then raise exception 'Enter at least one mark.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('course_result:' || p_application || ':' || p_course, 0));
  portal := public.course_exam_mark(p_application, p_course); mark := coalesce(p_exams, portal);
  select * into old_ from public.exam_results where application_id = p_application and course_code = p_course for update;
  if old_.id is not null then
    if old_.locked_at is not null or old_.published_at is not null then raise exception 'This result has been published or locked. An administrator or Academic Coordinator must reopen it for correction.'; end if;
    update public.exam_results set attendance = p_attendance, ca = p_ca, exams = mark, exams_source = case when mark = portal then 'exam_portal' else 'manual' end,
      exam_obj = 0, exam_prac = 0, grading_model = 'attendance_ca_exams_40_30_30', graded_by = auth.uid(), updated_at = now(), revision_no = coalesce(revision_no, 1) + 1 where id = old_.id;
  else
    insert into public.exam_results(application_id, course_code, attendance, ca, exams, exams_source, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at)
      values (p_application, p_course, p_attendance, p_ca, mark, case when mark = portal then 'exam_portal' else 'manual' end, 0, 0, 'attendance_ca_exams_40_30_30', auth.uid(), 1, now());
  end if;
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, case when old_.id is null then 'result_saved' else 'result_revised' end, p_application || ':' || p_course,
    format('model=attendance_ca_exams_40_30_30; attendance=%s; ca=%s; exams=%s; previous_model=%s; previous_legacy_obj=%s; previous_legacy_prac=%s', coalesce(p_attendance::text, 'not entered'), coalesce(p_ca::text, 'not entered'),
      coalesce(mark::text, 'not entered'), coalesce(old_.grading_model, 'new'), coalesce(old_.exam_obj, 0), coalesce(old_.exam_prac, 0)));
end $$;

-- In a file, an empty cell keeps what is already saved.
create or replace function public.tutor_bulk_save_results(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; ok int := 0; bad int := 0; old_ public.exam_results%rowtype; out jsonb := '[]'::jsonb;
begin
  if not has_role('tutor') then raise exception 'Tutors only'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Rows must be a JSON array.'; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      old_ := null;
      select * into old_ from public.exam_results where application_id = (r->>'application_id')::uuid and course_code = trim(r->>'course_code') and grading_model = 'attendance_ca_exams_40_30_30';
      perform public.tutor_save_result((r->>'application_id')::uuid, trim(r->>'course_code'), coalesce(nullif(r->>'attendance', '')::int, old_.attendance), coalesce(nullif(r->>'ca', '')::int, old_.ca), coalesce(nullif(r->>'exams', '')::int, old_.exams));
      ok := ok + 1;
    exception when others then bad := bad + 1; out := out || jsonb_build_array(jsonb_build_object('row', r, 'error', sqlerrm)); end;
  end loop;
  return jsonb_build_object('saved', ok, 'failed', bad, 'errors', out);
end $$;

-- A tutor sees the drafts saved so far, with the Exams mark the portal filled in.
select pg_temp.patch('public.tutor_roster()', $a$
            and (er.published_at is not null or er.grading_model='needs_review')$a$, '');
select pg_temp.patch('public.tutor_roster()', 'er.total,er.band,', 'er.total,er.band,er.exams_source,');

select pg_temp.patch('public.results_import(jsonb,boolean)', $a$"error":0}'; i int;$a$, $b$"error":0}'; i int; portal int;$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$      if v ~ '^[0-9]{1,3}([.]0+)?$' and v::numeric <= tops[i] then marks := marks || v::numeric::int;
      elsif msg is null then msg := (array['Attendance','CA','Exams'])[i] || case when v = '' then ' is empty. Type 0 only if the mark really is zero.' else ' must be a whole number from 0 to ' || tops[i] || '.' end; end if;
    end loop;$a$, $b$      if v = '' then marks := array_append(marks, null::int);
      elsif v ~ '^[0-9]{1,3}([.]0+)?$' and v::numeric <= tops[i] then marks := array_append(marks, v::numeric::int);
      elsif msg is null then msg := (array['Attendance','CA','Exams'])[i] || ' must be a whole number from 0 to ' || tops[i] || '.'; end if;
    end loop;
    if msg is null and num_nonnulls(variadic marks) = 0 then msg := 'No mark is entered on this row.'; end if;$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$        if old.id is null then state := 'new';
        elsif old.published_at is not null or old.locked_at is not null then
          if old.attendance = marks[1] and old.ca = marks[2] and old.exams = marks[3] and old.grading_model = 'attendance_ca_exams_40_30_30' then state := 'same';
          else msg := 'Already published. Reopen it for correction first.'; end if;
        elsif old.attendance = marks[1] and old.ca = marks[2] and old.exams = marks[3] and old.grading_model = 'attendance_ca_exams_40_30_30' then state := 'same';
        else state := 'change'; end if;$a$, $b$        -- An empty cell keeps the saved mark; an empty Exams cell takes the Exam Portal mark.
        portal := public.course_exam_mark(app.id, course);
        if old.grading_model = 'attendance_ca_exams_40_30_30' then marks := array[coalesce(marks[1], old.attendance), coalesce(marks[2], old.ca), coalesce(marks[3], old.exams)]; end if;
        marks := array[marks[1], marks[2], coalesce(marks[3], portal)];
        if old.id is null then state := 'new';
        elsif old.grading_model = 'attendance_ca_exams_40_30_30' and marks is not distinct from array[old.attendance, old.ca, old.exams] then state := 'same';
        elsif old.published_at is not null or old.locked_at is not null then msg := 'Already published. Reopen it for correction first.';
        else state := 'change'; end if;$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$(application_id, course_code, attendance, ca, exams, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at)
          values (app.id, course, marks[1], marks[2], marks[3], 0, 0,$a$, $b$(application_id, course_code, attendance, ca, exams, exams_source, exam_obj, exam_prac, grading_model, graded_by, revision_no, updated_at)
          values (app.id, course, marks[1], marks[2], marks[3], case when marks[3] = portal then 'exam_portal' else 'manual' end, 0, 0,$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', 'ca = marks[2], exams = marks[3], exam_obj = 0,', $b$ca = marks[2], exams = marks[3], exams_source = case when marks[3] = portal then 'exam_portal' else 'manual' end, exam_obj = 0,$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$'total', case when cardinality(marks) = 3 then marks[1] + marks[2] + marks[3] end)$a$,
$b$'total', case when cardinality(marks) = 3 then marks[1] + marks[2] + marks[3] end, 'marks', case when state is distinct from 'error' and cardinality(marks) = 3 then to_jsonb(marks) end,
      'missing', case when state is distinct from 'error' and cardinality(marks) = 3 then nullif(concat_ws(', ', case when marks[1] is null then 'Attendance' end, case when marks[2] is null then 'CA' end, case when marks[3] is null then 'Exams' end), '') end)$b$);

select pg_temp.patch('public.results_overview(uuid,text)', 'e.attendance, e.ca, e.exams, e.total, e.band,', 'e.attendance, e.ca, e.exams, e.exams_source, e.total, e.band,');

-- ---------- 5. publishing ----------
select pg_temp.patch('public.publish_result(uuid)', $a$  update public.exam_results set published_at = now()$a$, $b$  if r.grading_model = 'attendance_ca_exams_40_30_30' and num_nulls(r.attendance, r.ca, r.exams) > 0 then
    raise exception using errcode = '22023', message = 'Attendance, CA and Exams must all be entered before this result can be published.'; end if;
  update public.exam_results set published_at = now()$b$);
select pg_temp.patch('public.results_publish(uuid[])', $a$and grading_model <> 'needs_review' order by id loop$a$, $b$and grading_model <> 'needs_review'
      and (grading_model <> 'attendance_ca_exams_40_30_30' or num_nulls(attendance, ca, exams) = 0) order by id loop$b$);
-- The student is told once, when the last course is published and the full result opens.
select pg_temp.patch('public.notify_result_published(uuid)', 'where e.id = p_result;', 'where e.id = p_result and public.application_results_ready(a.id);');
update public.notification_templates set title = 'Your full result is ready', body = 'All your courses are marked and published. Open Results in your Student Portal to see and print your full result.'
 where key = 'result_published' and body = 'A new academic result is now available in your Academic Record.';
-- A reopened result picks up an exam mark that changed while it was published.
select pg_temp.patch('public.reopen_result_for_correction(uuid,text)', $a$trim(p_reason));
  return r;$a$, $b$trim(p_reason));
  perform public.course_exam_sync(r.application_id, r.course_code);
  select * into r from public.exam_results where id = p_result;
  return r;$b$);
-- Result statements and transcripts follow the same rule.
select pg_temp.patch('public.ahct_academic_document_eligibility(uuid,text)', $a$ if p_key='academic_transcript' and (total_courses=0$a$, $b$ if (total_courses=0$b$);
select pg_temp.patch('public.ahct_academic_document_eligibility(uuid,text)', $a$'Final transcript requires published, reviewed results$a$, $b$'This document requires published, reviewed results$b$);
select pg_temp.patch('public.student_document_snapshot(uuid,text)', $a$r.published_at is not null and r.grading_model<>'needs_review';$a$, $b$r.published_at is not null and r.grading_model<>'needs_review' and public.application_results_ready(a.id);$b$);

-- ---------- 6. what a student sees ----------
select pg_temp.patch('public.portal_data()', $a$              when er.id is null
                or er.published_at is null$a$, $b$              when er.id is null
                or er.published_at is null
                or not public.application_results_ready(ap.id)$b$);
select pg_temp.patch('public.portal_data()', 'group by a.id, a.intake_id, a.user_id', 'group by a.id, a.intake_id, a.user_id
      having public.application_results_ready(a.id)');
select pg_temp.patch('public.student_academic_record(uuid)', $a$when er.published_at is null then jsonb_build_object('published',false,$a$, $b$when er.published_at is null or not public.application_results_ready(aid) then jsonb_build_object('published',false,'held',er.published_at is not null,$b$);
select pg_temp.patch('public.student_academic_record(uuid)', $a$round(avg(er.total) filter(where er.published_at is not null and$a$, $b$round(avg(er.total) filter(where public.application_results_ready(aid) and er.published_at is not null and$b$);
select pg_temp.patch('public.published_student_results(uuid)', 'where er.application_id=p_application and er.published_at is not null;', 'where er.application_id=p_application and er.published_at is not null and public.application_results_ready(p_application);');
select pg_temp.patch('public.my_data_export()', 'where application_id = any (mine) and published_at is not null)', 'where application_id = any (mine) and published_at is not null and public.application_results_ready(application_id))');
select pg_temp.patch('public.my_data_export()', $a$'score', case when e.results_published_at is not null then t.final_score end, 'out_of', case when e.results_published_at is not null then t.max_score end)$a$, $b$'score', case when public.portal_exam_result_open(c.id) then t.final_score end, 'out_of', case when public.portal_exam_result_open(c.id) then t.max_score end)$b$);

create or replace function public.portal_exam_attempt_history(p_candidate uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'attempt_no', a.attempt_no, 'status', a.status, 'started_at', a.started_at, 'submitted_at', a.submitted_at,
      'auto_submitted', a.auto_submitted, 'auto_submit_reason', a.auto_submit_reason, 'warnings', a.proctor_warnings,
      'counts', a.id = public.portal_exam_result_attempt(p_candidate, false),
      'score', case when o.open and a.status <> 'in_progress' and not a.needs_marking then a.final_score end,
      'max_score', case when o.open and a.status <> 'in_progress' and not a.needs_marking then a.max_score end
    ) order by a.attempt_no), '[]'::jsonb)
  from public.portal_exam_attempts a cross join (select public.portal_exam_result_open(p_candidate) as open) o where a.candidate_id = p_candidate
$$;

-- The Exam Portal never receives a mark, not even after the full result is out: that is shown in the Student Portal.
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$case when e.show_score_on_submit and a.status in ('submitted','graded') and not a.needs_marking then a.final_score end score,$a$, 'null::numeric score,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end graded_score,$a$, 'null::numeric graded_score, public.portal_exam_result_open(c.id) full_result_ready,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$case when e.results_published_at is not null and a.status = 'graded' then a.feedback end feedback,$a$, 'null::text feedback,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end graded_max,$a$, 'null::numeric graded_max,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end graded_passed,$a$, 'null::boolean graded_passed,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', 'public.portal_exam_attempt_history(c.id) history', $b$(select coalesce(jsonb_agg(h - 'score' - 'max_score' order by n), '[]'::jsonb) from jsonb_array_elements(public.portal_exam_attempt_history(c.id)) with ordinality z(h, n)) history$b$);
select pg_temp.patch('public.portal_exam_submit(text,jsonb,boolean)', $a$'score', case when e.show_score_on_submit and not a.needs_marking then a.final_score end,
    'max_score', case when e.show_score_on_submit then a.max_score end,$a$, $b$'score', null, 'max_score', null,$b$);

-- Signed-in Student Portal: the exam and its slip open together with the full result.
select pg_temp.patch('public.portal_exam_results(text,text)', $a$        when e.results_published_at is null or a.status <> 'graded' or a.needs_marking then 'being_marked'
        else 'published' end state,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then jsonb_build_object($a$, $b$        when not a.needs_marking and a.final_score is not null and public.portal_exam_result_open(c.id) then 'published'
        when e.results_published_at is null or a.status <> 'graded' or a.needs_marking then 'being_marked'
        else 'marked' end state,
      case when a.status <> 'in_progress' and not a.needs_marking and a.final_score is not null and public.portal_exam_result_open(c.id) then jsonb_build_object($b$);
select pg_temp.patch('public.portal_exam_results(text,text)', $a$'published_at', e.results_published_at,$a$, $b$'published_at', coalesce(e.results_published_at, a.graded_at, a.submitted_at),$b$);
select pg_temp.patch('public.student_portal_exams()', $a$a.id = public.portal_exam_result_attempt(c.id, true)$a$, $b$a.id = public.portal_exam_result_attempt(c.id, true)
  cross join lateral (select public.portal_exam_result_open(c.id) as open) o$b$);
select pg_temp.patch('public.student_portal_exams()', $a$'score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end,
      'max_score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end,
      'passed', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end$a$,
$b$'score', case when o.open and a.status <> 'in_progress' and not a.needs_marking then a.final_score end,
      'max_score', case when o.open and a.status <> 'in_progress' and not a.needs_marking then a.max_score end,
      'passed', case when o.open and a.status <> 'in_progress' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end$b$);

-- Every course the student is enrolled on. Held, it says which parts are recorded and never a mark.
create or replace function public.my_full_result()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_email text; a public.applications%rowtype; rows jsonb; n int; ready int; avg_ numeric; who text;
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
    select ac.course_code from public.application_courses ac where a.id is not null and ac.application_id = a.id and not coalesce(ac.deferred, false)
    union select m.course_code from mine m where a.id is null
  ), sums as (
    select k.course_code, co.name, co.category, r.*, x.*, coalesce(r.grading_model = 'legacy_ca_exam_obj_prac', false) as legacy
    from course k join public.courses co on co.code = k.course_code
    left join lateral (select e.id as rid, e.attendance, e.ca, e.legacy_ca, e.exams, e.exam_obj, e.exam_prac, e.total, e.band, e.published_at, e.grading_model,
        e.published_at is not null and e.grading_model <> 'needs_review' as ok from public.exam_results e where e.application_id = a.id and e.course_code = k.course_code) r on true
    left join lateral (select count(*) as exam_n, coalesce(bool_and(m.done), false) as exam_done, bool_and(coalesce(m.absent, false)) as all_absent,
        jsonb_agg(jsonb_build_object('title', m.title, 'mode', m.mode, 'absent', coalesce(m.absent, false), 'sat', m.submitted_at) order by m.submitted_at) as items
      from mine m where m.course_code = k.course_code) x on true
  )
  select count(*), count(*) filter (where ok), round(avg(total) filter (where ok), 1),
    jsonb_agg(jsonb_build_object('code', course_code, 'name', name, 'category', category, 'ready', coalesce(ok, false), 'source', 'course',
      'attendance', case when not legacy then attendance end, 'ca', case when legacy then coalesce(legacy_ca, ca) else ca end, 'exams', case when not legacy then exams end,
      'objective', case when legacy then exam_obj end, 'practical', case when legacy then exam_prac end,
      'items', items, 'total', total, 'grade', band, 'published_at', published_at,
      'progress', jsonb_build_object('attendance', coalesce(ok, false) or attendance is not null, 'ca', coalesce(ok, false) or ca is not null, 'exams', coalesce(ok, false) or exams is not null, 'published', coalesce(ok, false))) order by category, name)
  into n, ready, avg_, rows from sums;
  if n = 0 then return jsonb_build_object('state', 'none', 'total', 0, 'published', 0, 'courses', '[]'::jsonb); end if;
  if ready < n then
    return jsonb_build_object('state', 'held', 'total', n, 'published', ready, 'enrolled', a.id is not null,
      'courses', (select jsonb_agg(jsonb_build_object('code', x->'code', 'name', x->'name', 'ready', x->'ready', 'progress', x->'progress')) from jsonb_array_elements(rows) x));
  end if;
  select coalesce(nullif(trim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), p.full_name) into who from public.profiles p where p.id = me;
  return jsonb_build_object('state', 'ready', 'total', n, 'published', ready, 'courses', rows, 'average', avg_,
    'grade', case when avg_ >= 70 then 'Distinction' when avg_ >= 60 then 'Credit' when avg_ >= 50 then 'Pass' else 'Fail' end,
    'student', jsonb_build_object('name', who, 'student_id', a.student_id, 'intake', (select label from public.intakes where id = a.intake_id), 'admitted', a.admission_decision = 'approved'),
    'reference', 'AHR-' || upper(left(replace(a.id::text, '-', ''), 10)),
    'published_at', (select max((x->>'published_at')::timestamptz) from jsonb_array_elements(rows) x),
    'institution', public.portal_exam_slip_identity() - 'logo_mime');
end $$;
revoke all on function public.my_full_result() from public, anon;
grant execute on function public.my_full_result() to authenticated;

-- ---------- 7. marks already in the Exam Portal, and the new letterhead ----------
do $$ declare x record; begin
  for x in select distinct ac.application_id, ac.course_code from public.application_courses ac join public.applications a on a.id = ac.application_id and a.admission_decision = 'approved'
    join public.portal_exams e on e.course_code = ac.course_code and e.status in ('published','closed') loop perform public.course_exam_sync(x.application_id, x.course_code); end loop;
end $$;
-- ---------- 8. the letterhead an administrator can change ----------
-- The name printed at the top of student documents: the last word is orange, the words before it charcoal.
-- organisation_name stays as the registered company that receives payments.
alter table public.institution_document_identity add column if not exists letterhead_name text not null default 'Student Hub';
alter table public.institution_document_identity_profiles add column if not exists letterhead_name text not null default 'Student Hub';
do $$ begin
  alter table public.institution_document_identity add constraint institution_document_identity_letterhead_check check (letterhead_name = btrim(letterhead_name) and length(letterhead_name) between 2 and 40);
  alter table public.institution_document_identity_profiles add constraint institution_document_identity_profiles_letterhead_check check (letterhead_name = btrim(letterhead_name) and length(letterhead_name) between 2 and 40);
exception when duplicate_object then null; end $$;
select pg_temp.patch('public.ahct_publish_document_identity(uuid,uuid)', 'organisation_name=p.organisation_name,', 'letterhead_name=p.letterhead_name,organisation_name=p.organisation_name,');
select pg_temp.patch('public.portal_exam_slip_identity()', $a$jsonb_build_object('organisation_name', organisation_name,$a$, $b$jsonb_build_object('letterhead_name', letterhead_name, 'organisation_name', organisation_name,$b$);
-- A signed-in student may open the published logo, and no other file there, so that slips show it too.
select pg_temp.patch('public.my_exam_results()', $a$public.portal_exam_slip_identity() - 'logo_path' - 'logo_mime'$a$, $b$public.portal_exam_slip_identity() - 'logo_mime'$b$);
create or replace function public.is_published_document_logo(p_name text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.institution_document_identity where id = true and logo_path = p_name)
$$;
revoke all on function public.is_published_document_logo(text) from public, anon;
grant execute on function public.is_published_document_logo(text) to authenticated;
drop policy if exists document_logo_read on storage.objects;
create policy document_logo_read on storage.objects for select to authenticated using (bucket_id = 'institution-document-logos' and public.is_published_document_logo(name));
select pg_temp.patch('public.portal_exam_publish_results(uuid,boolean)', 'Mark at least one submission before publishing results.', 'Mark at least one submission before you finish marking.');
-- Copies made in the old design are made again with the Student Hub letterhead.
-- The stored logo has the company name written in it; without one, documents use the A symbol. A logo uploaded later is used again.
update public.institution_document_identity set revision = revision + 1, logo_path = null, logo_mime = null, updated_at = now() where id = true;
update public.institution_document_identity_profiles set logo_path = null, logo_mime = null, updated_at = now() where logo_path is not null;
