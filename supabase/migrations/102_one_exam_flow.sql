-- V20.12: one flow for every student, whichever way they were registered and however they sat the exam.
--   1. An admitted student goes into the Student Portal without an extra confirmation (this also ends a page loop).
--   2. The registration (student) ID is the first password of office-registered students. Nobody is made to change it.
--   3. Exams on paper and practical exams are marked, published and shown exactly like online ones.
--   4. Published scores show on the Exam Portal. The full result is held until every enrolled course is published.

-- Changes one piece of an existing function. Stops if the piece is not there exactly once.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn::regprocedure);
begin
  if position(p_now in def) > 0 then return; end if;
  if (length(def) - length(replace(def, p_was, ''))) / length(p_was) <> 1 then raise exception 'Could not change %: %', p_fn, left(p_was, 60); end if;
  execute replace(def, p_was, p_now);
end $$;

-- ---------- 1. entering the Student Portal ----------
create or replace function public.student_portal_enter()
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; j jsonb; k text;
begin
  if auth.uid() is null then return false; end if;
  if public.student_portal_access() then return true; end if;
  select * into a from public.applications where user_id = auth.uid() and admission_decision = 'approved' order by created_at desc limit 1;
  if not found then return false; end if;
  j := to_jsonb(a);
  foreach k in array array['documentation_status', 'docs_status'] loop
    if j ? k and lower(coalesce(j->>k, 'pending')) not in ('approved','verified','successful','complete','completed') then return false; end if;
  end loop;
  -- An earlier admission may have been reversed: the portal then follows the current one.
  insert into public.student_portal_transitions(user_id, application_id, acceptance_version) values (auth.uid(), a.id, '2026-12-auto')
  on conflict (user_id) do update set application_id = excluded.application_id, accepted_at = now(), acceptance_version = excluded.acceptance_version;
  insert into public.audit_log(actor, action, target, note) values (auth.uid(), 'student_portal_transition', coalesce(a.student_id, a.id::text), 'Student Portal opened at sign-in after admission');
  return public.student_portal_access();
end $$;
revoke all on function public.student_portal_enter() from public, anon;
grant execute on function public.student_portal_enter() to authenticated;

-- ---------- 2. the registration ID as the first password ----------
-- Which ID was set as whose password, so a password the student chose is never replaced.
create table if not exists public.student_first_passwords (
  user_id uuid primary key references auth.users(id) on delete cascade,
  student_id text not null,
  set_at timestamptz not null default now()
);
alter table public.student_first_passwords enable row level security;
revoke all on public.student_first_passwords from public, anon, authenticated;

-- Sets the ID as the password; without an ID yet, the account stays locked behind a random one.
create or replace function public.student_set_temporary_password(p_user uuid)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare sid text; old_id text; pw text; never boolean;
begin
  if exists (select 1 from public.staff where id = p_user) then raise exception 'Staff accounts cannot receive a student first password.'; end if;
  select encrypted_password, last_sign_in_at is null into pw, never from auth.users where id = p_user;
  if not found then return; end if;
  select student_id into old_id from public.student_first_passwords where user_id = p_user;
  if not never and coalesce(pw, '') <> '' then
    if crypt('12345678', pw) is distinct from pw and (old_id is null or crypt(old_id, pw) is distinct from pw) then return; end if;
  end if;
  select student_id into sid from public.applications where user_id = p_user and student_id is not null and status not in ('rejected','expired')
   order by (admission_decision = 'approved') desc, created_at desc limit 1;
  update auth.users
     set encrypted_password = crypt(coalesce(sid, gen_random_uuid()::text || gen_random_uuid()::text), gen_salt('bf', 10)),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('must_change_password', false, 'temporary_password_set_at', now()),
         updated_at = now()
   where id = p_user;
  if sid is null then delete from public.student_first_passwords where user_id = p_user;
  else insert into public.student_first_passwords(user_id, student_id) values (p_user, sid) on conflict (user_id) do update set student_id = excluded.student_id, set_at = now(); end if;
end $$;
revoke all on function public.student_set_temporary_password(uuid) from public, anon, authenticated;
grant execute on function public.student_set_temporary_password(uuid) to service_role;

-- Whether the signed-in student still uses the ID as the password (for the reminder and the data download).
create or replace function public.student_password_is_id()
returns boolean language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select crypt(f.student_id, u.encrypted_password) = u.encrypted_password
    from public.student_first_passwords f join auth.users u on u.id = f.user_id where f.user_id = auth.uid()), false)
$$;
revoke all on function public.student_password_is_id() from public, anon;
grant execute on function public.student_password_is_id() to authenticated;

-- The password follows the ID as soon as one is issued, for accounts the office created.
create or replace function public.student_id_first_password()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from auth.users u where u.id = new.user_id and (u.raw_user_meta_data->>'created_from' in ('exam_portal','internal_registration') or u.raw_user_meta_data->>'manual_import' = 'true'))
     and not exists (select 1 from public.staff where id = new.user_id) then
    perform public.student_set_temporary_password(new.user_id);
  end if;
  return null;
end $$;
revoke all on function public.student_id_first_password() from public, anon, authenticated;
drop trigger if exists applications_first_password_new on public.applications;
create trigger applications_first_password_new after insert on public.applications for each row when (new.student_id is not null) execute function public.student_id_first_password();
drop trigger if exists applications_first_password_change on public.applications;
create trigger applications_first_password_change after update on public.applications for each row
  when (new.student_id is not null and new.student_id is distinct from old.student_id) execute function public.student_id_first_password();

select pg_temp.patch('public.my_data_export()', $a$  if not public.check_rate_limit('mydata:'$a$,
$b$  if public.student_password_is_id() then raise exception using errcode = '42501', message = 'Your password is still your student ID. Choose your own password in your profile first, then download your information.'; end if;
  if not public.check_rate_limit('mydata:'$b$);

-- Bulk registration gives the ID at once, because these students sign in to pay and finish their form.
create or replace function public.registration_id_for(p_application uuid, p_intake uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare sid text;
begin
  select student_id into sid from public.applications where id = p_application for update;
  if sid is not null then return sid; end if;
  loop
    sid := public.next_student_id(p_intake);
    exit when not exists (select 1 from public.applications where student_id = sid) and not exists (select 1 from public.student_id_reservations where student_id = sid);
  end loop;
  insert into public.student_id_reservations(student_id, intake_id, application_id) values (sid, p_intake, p_application);
  update public.applications set student_id = sid where id = p_application;
  return sid;
end $$;
revoke all on function public.registration_id_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.registration_id_for(uuid, uuid) to service_role;
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', 'insert into public.manual_registration_sources(source_reference,application_id,batch_id)',
  'perform public.registration_id_for(a_id,i.id); insert into public.manual_registration_sources(source_reference,application_id,batch_id)');
comment on function public.ahct_import_application_row(uuid,integer,uuid,uuid) is
 'Atomic draft import for an office-created student. Gives the registration ID; never grants paid status or admission.';
-- A student who already has an ID can still finish the paid form (before, the form was not saved for them).
select pg_temp.patch('public.finalize_paid_application(uuid,jsonb,text)', 'if a.student_id is not null then return a.student_id; end if;', $b$if a.student_id is not null and a.status <> 'paid' then return a.student_id; end if;$b$);
select pg_temp.patch('public.finalize_paid_application(uuid,jsonb,text)', $a$prefix:='AHCT'||$a$,
$b$if a.student_id is not null then
  update public.applications set status='submitted',form_data=coalesce(a.form_data,'{}'::jsonb)||p_form,passport_path=p_passport,submitted_at=coalesce(submitted_at,now()) where id=a.id;
  return a.student_id;
 end if;
 prefix:='AHCT'||$b$);

-- ---------- 3. online, paper and practical exams ----------
alter table public.portal_exams
  add column if not exists exam_mode text not null default 'online' check (exam_mode in ('online','paper','practical')),
  add column if not exists paper_total numeric(8,2) check (paper_total is null or paper_total between 1 and 1000);
alter table public.portal_exam_attempts
  add column if not exists mode text not null default 'online' check (mode in ('online','paper','practical')),
  add column if not exists absent boolean not null default false,
  add column if not exists manual_total numeric(10,2) check (manual_total is null or manual_total >= 0);

create or replace function public.portal_exam_mode_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.exam_mode is distinct from old.exam_mode or new.paper_total is distinct from old.paper_total)
     and exists (select 1 from public.portal_exam_attempts where exam_id = old.id) then
    raise exception 'How this exam is taken cannot change after candidates have taken it.';
  end if;
  return new;
end $$;
revoke all on function public.portal_exam_mode_guard() from public, anon, authenticated;
drop trigger if exists portal_exams_mode_guard on public.portal_exams;
create trigger portal_exams_mode_guard before update on public.portal_exams for each row execute function public.portal_exam_mode_guard();

-- Marks available: the questions when there are any, otherwise the total set for a paper or practical exam.
create or replace function public.portal_exam_max(p_exam uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(marks) from public.portal_exam_questions where exam_id = p_exam), (select paper_total from public.portal_exams where id = p_exam))
$$;
revoke all on function public.portal_exam_max(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_max(uuid) to service_role;

create or replace function public.portal_exam_recompute(p_attempt uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; s jsonb; total numeric := 0; missing boolean := false; q record; v jsonb;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  if a.mode <> 'online' then
    s := jsonb_build_object('auto_scores', '{}'::jsonb, 'auto_score', null, 'max_score', public.portal_exam_max(a.exam_id));
  else s := public.portal_exam_autoscore(a.exam_id, a.answers); end if;
  if a.absent then total := 0;
  elsif a.manual_total is not null then total := a.manual_total;
  else
    for q in select id from public.portal_exam_questions where exam_id = a.exam_id loop
      v := coalesce(a.manual_scores -> q.id::text, s->'auto_scores' -> q.id::text);
      if v is null then missing := true; else total := total + (v #>> '{}')::numeric; end if;
    end loop;
  end if;
  if a.integrity_decision = 'void' then total := 0;
  elsif a.integrity_decision = 'penalty' then total := greatest(0, total - coalesce(a.integrity_penalty, 0)); end if;
  update public.portal_exam_attempts set auto_scores = s->'auto_scores', auto_score = (s->>'auto_score')::numeric,
    max_score = (s->>'max_score')::numeric, needs_marking = missing and coalesce(a.integrity_decision, '') <> 'void', final_score = total
  where id = p_attempt;
end $$;
revoke all on function public.portal_exam_recompute(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_recompute(uuid) to service_role;

-- Marks for candidates who did not sit online: typed in one at a time or uploaded. One set of rules for both.
-- Each row: { row, candidate_id or student_id, name, mark | scores {question: mark} | absent, feedback, confirmed }.
create or replace function public.portal_exam_offline_marks(p_exam uuid, p_rows jsonb, p_mode text, p_sat_on date default null, p_save boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; r jsonb; c public.portal_exam_candidates%rowtype; a public.portal_exam_attempts%rowtype; out_rows jsonb := '[]'; seen uuid[] := '{}';
  n int := 0; hits int; top numeric; sid text; v text; k text; q numeric; mark numeric; is_abs boolean; scores jsonb; per_q boolean; fb text; msg text; warn text; state text; before jsonb; who text; aid uuid; sat timestamptz;
  counts jsonb := '{"new":0,"change":0,"same":0,"error":0}';
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception using errcode = '42501', message = 'You can only mark exams you manage.'; end if;
  if p_mode is null or p_mode not in ('paper','practical') then raise exception using errcode = '22023', message = 'Choose Paper or Practical.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception using errcode = '22023', message = 'There are no marks to save.'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception using errcode = '22023', message = 'Enter up to 1,000 marks at a time.'; end if;
  select * into e from public.portal_exams where id = p_exam;
  if e.status = 'draft' then raise exception using errcode = '22023', message = 'Publish the exam before entering marks.'; end if;
  top := public.portal_exam_max(p_exam);
  if coalesce(top, 0) <= 0 then raise exception using errcode = '22023', message = 'Set the total marks for this exam first.'; end if;
  if p_sat_on > current_date then raise exception using errcode = '22023', message = 'The exam date cannot be in the future.'; end if;
  sat := least(now(), coalesce(p_sat_on::timestamptz + interval '9 hours', e.opens_at, now()));
  select full_name into who from public.staff where id = auth.uid();
  for r in select value from jsonb_array_elements(p_rows) loop
    n := n + 1; msg := null; warn := null; state := null; before := null; mark := null; scores := '{}'; c := null; a := null; hits := 0;
    sid := trim(coalesce(r->>'student_id', '')); v := lower(trim(coalesce(r->>'mark', '')));
    is_abs := coalesce(r->>'absent' = 'true', false) or v in ('absent','abs','ab');
    per_q := not is_abs and jsonb_typeof(r->'scores') = 'object';
    fb := nullif(left(trim(coalesce(r->>'feedback', '')), 5000), '');
    if coalesce(r->>'candidate_id', '') <> '' then select count(*) into hits from public.portal_exam_candidates where exam_id = p_exam and id::text = r->>'candidate_id';
    elsif sid <> '' then select count(*) into hits from public.portal_exam_candidates where exam_id = p_exam and lower(candidate_ref) = lower(sid);
    else msg := 'Student ID is needed.'; end if;
    if msg is null and hits = 0 then msg := 'No candidate on this exam has this Student ID.'; elsif hits > 1 then msg := 'More than one candidate has this Student ID.'; end if;
    if msg is null then
      select * into c from public.portal_exam_candidates where exam_id = p_exam and case when coalesce(r->>'candidate_id', '') <> '' then id::text = r->>'candidate_id' else lower(candidate_ref) = lower(sid) end;
      sid := c.candidate_ref;
      if c.id = any (seen) then msg := 'This student is in the list more than once.'; end if; seen := seen || c.id;
    end if;
    if msg is null and per_q then
      for k, v in select * from jsonb_each_text(r->'scores') loop
        select marks into q from public.portal_exam_questions where exam_id = p_exam and id::text = k;
        if q is null then msg := 'A mark is for a question that is not in this exam.'; exit; end if;
        if coalesce(v, '') !~ '^[0-9]{1,4}([.][0-9]{1,2})?$' then msg := 'Enter a mark for every question.'; exit; end if;
        if v::numeric > q then msg := 'A mark is higher than the marks for its question.'; exit; end if;
        scores := scores || jsonb_build_object(k, v::numeric); mark := coalesce(mark, 0) + v::numeric;
      end loop;
      if msg is null and (select count(*) from jsonb_object_keys(scores)) < (select count(*) from public.portal_exam_questions where exam_id = p_exam) then msg := 'Enter a mark for every question.'; end if;
    elsif msg is null and is_abs then mark := 0;
    elsif msg is null then
      if v = '' then msg := 'The mark is empty. Type 0 only if it really is zero, or Absent.';
      elsif v !~ '^[0-9]{1,4}([.][0-9]{1,2})?$' or v::numeric > top then msg := 'The mark must be a number from 0 to ' || trim_scale(top) || ', or Absent.';
      else mark := v::numeric; end if;
    end if;
    if msg is null then
      if p_save then perform 1 from public.portal_exam_candidates where id = c.id for update; end if;
      select * into a from public.portal_exam_attempts where candidate_id = c.id order by attempt_no desc limit 1;
      if a.id is not null and a.status = 'in_progress' then msg := 'This student is sitting the exam online now.';
      elsif a.id is not null and a.mode = 'online' then msg := 'This student took the exam online. Mark that submission instead.';
      elsif a.id is null then state := 'new';
      else
        before := jsonb_build_object('mark', a.final_score, 'absent', a.absent);
        state := case when a.absent = is_abs and a.final_score = mark and a.mode = p_mode and (not per_q or a.manual_scores = scores) and a.feedback is not distinct from coalesce(fb, a.feedback) then 'same' else 'change' end;
      end if;
    end if;
    if msg is null and coalesce(trim(r->>'name'), '') <> '' and public.person_name_key(r->>'name') <> public.person_name_key(c.full_name) then
      warn := 'The list says ' || left(trim(r->>'name'), 80) || ', but this ID belongs to ' || c.full_name || '.';
      if p_save and state in ('new','change') and r->>'confirmed' is distinct from 'true' then msg := warn || ' Not saved.'; end if;
    end if;
    if msg is not null then state := 'error'; end if;
    if p_save and state in ('new','change') then
      if state = 'new' then
        insert into public.portal_exam_attempts(exam_id, candidate_id, attempt_no, status, started_at, deadline_at, submitted_at, max_score, mode)
          values (p_exam, c.id, 1, 'submitted', sat, sat, sat, top, p_mode) returning id into aid;
      else aid := a.id; end if;
      update public.portal_exam_attempts set mode = p_mode, absent = is_abs, manual_total = case when is_abs or per_q then null else mark end, manual_scores = scores,
        feedback = coalesce(fb, feedback), status = 'graded', graded_by = auth.uid(), graded_by_name = coalesce(who, 'Staff'), graded_at = now(),
        submitted_at = case when p_sat_on is not null then sat else submitted_at end where id = aid;
      perform public.portal_exam_recompute(aid);
      insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_offline_marked', aid::text,
        format('%s: %s, %s, %s; before=%s', e.title, sid, p_mode, case when is_abs then 'absent' else mark::text || '/' || top::text end, coalesce(before::text, 'none')));
    end if;
    counts := jsonb_set(counts, array[state], to_jsonb((counts->>state)::int + 1));
    out_rows := out_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('row', coalesce(r->'row', to_jsonb(n + 1)), 'student_id', left(sid, 64), 'name', c.full_name, 'state', state, 'message', msg, 'warning', warn, 'before', before, 'mark', mark, 'absent', is_abs)));
  end loop;
  return jsonb_build_object('saved', p_save, 'total', top, 'counts', counts, 'rows', out_rows);
end $$;
revoke all on function public.portal_exam_offline_marks(uuid, jsonb, text, date, boolean) from public, anon;
grant execute on function public.portal_exam_offline_marks(uuid, jsonb, text, date, boolean) to authenticated;

-- Takes back a paper mark entered by mistake, so the student can be marked again or sit online.
create or replace function public.portal_exam_offline_clear(p_attempt uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; who text;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  if not found or not public.portal_exam_can_manage(a.exam_id) then raise exception using errcode = '42501', message = 'Mark not found or not yours to change.'; end if;
  if a.mode = 'online' then raise exception using errcode = '22023', message = 'Only paper and practical marks can be removed here.'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  if e.results_published_at is not null and not public.is_admin() then raise exception using errcode = '42501', message = 'The results are published. Withdraw them first, or ask an administrator.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  delete from public.portal_exam_attempts where id = p_attempt;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_offline_removed', p_attempt::text,
    e.title || ': ' || (select candidate_ref from public.portal_exam_candidates where id = a.candidate_id) || ', was ' || case when a.absent then 'absent' else a.final_score::text end);
end $$;
revoke all on function public.portal_exam_offline_clear(uuid) from public, anon;
grant execute on function public.portal_exam_offline_clear(uuid) to authenticated;

-- A paper exam needs a total instead of questions, and is never started online.
select pg_temp.patch('public.portal_exam_set_status(uuid,text)', 'if not exists (select 1 from public.portal_exam_questions where exam_id = p_exam)', $b$if e.exam_mode <> 'online' and e.paper_total > 0 then null; elsif not exists (select 1 from public.portal_exam_questions where exam_id = p_exam)$b$);
select pg_temp.patch('public.portal_exam_start(text,text,uuid,text,text,text)', $a$if e.status <> 'published' then raise exception 'EXAM_CLOSED'; end if;$a$, $b$if e.status <> 'published' then raise exception 'EXAM_CLOSED'; end if; if e.exam_mode <> 'online' then raise exception 'EXAM_NOT_ONLINE'; end if;$b$);
select pg_temp.patch('public.portal_exam_public_schedule()', 'e.closes_at, e.duration_minutes,', 'e.closes_at, e.duration_minutes, e.exam_mode,');

-- ---------- 4. scores for candidates and students ----------
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$(e.results_published_at is not null and a.status = 'graded' and not a.needs_marking) result_ready,$a$,
$b$(e.results_published_at is not null and a.status = 'graded' and not a.needs_marking) result_ready,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end graded_max,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end graded_passed,
      case when e.results_published_at is not null then coalesce(a.absent, false) end absent, coalesce(a.mode, e.exam_mode) exam_mode,$b$);
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', '(select coalesce(sum(marks), 0) from public.portal_exam_questions q where q.exam_id = e.id) total_marks,', 'coalesce(public.portal_exam_max(e.id), 0) total_marks,');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$return jsonb_build_object('name', who, 'exams', out,$a$,
$b$return jsonb_build_object('name', who, 'candidate_ref', (select c.candidate_ref from public.portal_exam_candidates c where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) limit 1), 'exams', out,$b$);
select pg_temp.patch('public.portal_exam_results(text,text)', 'a.auto_submitted, a.attempt_no,', 'a.auto_submitted, a.attempt_no, coalesce(a.mode, e.exam_mode) exam_mode, e.results_published_at is not null and coalesce(a.absent, false) absent,');
select pg_temp.patch('public.portal_exam_results(text,text)', 'where q.exam_id = e.id group by q.kind) s)', 'where q.exam_id = e.id group by q.kind) s where a.manual_total is null and not a.absent)');
select pg_temp.patch('public.student_portal_exams()', $a$'status', e.status,$a$, $b$'status', e.status, 'exam_mode', coalesce(a.mode, e.exam_mode), 'absent', e.results_published_at is not null and coalesce(a.absent, false),$b$);

-- The full result: every course the student is enrolled on. A course is ready when its Course result is published or,
-- if it has none, when every exam the student has for it is published. Until all are ready no mark is included.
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
    select e.id, e.title, e.course_code, coalesce(t.mode, e.exam_mode) as mode, t.absent, t.final_score, t.max_score, t.submitted_at, e.results_published_at,
      (e.results_published_at is not null and t.status = 'graded' and not t.needs_marking) as done
    from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.portal_exam_attempts t on t.id = public.portal_exam_result_attempt(c.id, false)
    where (c.user_id = me or c.email = v_email) and e.course_code is not null
  ), course as (
    select ac.course_code from public.application_courses ac where a.id is not null and ac.application_id = a.id and not coalesce(ac.deferred, false)
    union select m.course_code from mine m where a.id is null
  ), sums as (
    select k.course_code, co.name, co.category, r.id as rid, r.attendance, r.ca, r.exams as exam_mark, r.total as course_total, r.published_at as course_published,
      (r.id is not null and r.published_at is not null and r.grading_model <> 'needs_review') as course_done, x.*
    from course k join public.courses co on co.code = k.course_code
    left join public.exam_results r on r.application_id = a.id and r.course_code = k.course_code
    left join lateral (select count(*) as exam_n, count(*) filter (where m.done) as exam_done, bool_and(coalesce(m.absent, false)) as all_absent,
        round(avg(case when m.done then m.final_score * 100 / nullif(m.max_score, 0) end), 1) as pct, max(m.results_published_at) as exam_published,
        jsonb_agg(jsonb_build_object('title', m.title, 'mode', m.mode, 'absent', coalesce(m.absent, false), 'score', m.final_score, 'max', m.max_score,
          'percent', round(m.final_score * 100 / nullif(m.max_score, 0), 1), 'sat', m.submitted_at) order by m.submitted_at) as items
      from mine m where m.course_code = k.course_code) x on true
  ), final as (
    select s.*, case when rid is not null then course_done else exam_n > 0 and exam_done = exam_n end as ok,
      case when rid is not null then course_total::numeric else pct end as total,
      rid is null and coalesce(all_absent, false) as absent from sums s
  )
  select count(*), count(*) filter (where ok), round(avg(total) filter (where ok), 1),
    jsonb_agg(jsonb_build_object('code', course_code, 'name', name, 'category', category, 'ready', ok, 'source', case when rid is not null then 'course' when exam_n > 0 then 'exam' end,
      'attendance', case when rid is not null then attendance end, 'ca', case when rid is not null then ca end, 'exams', case when rid is not null then exam_mark end,
      'items', case when rid is null then items end, 'total', total, 'absent', absent, 'published_at', case when rid is not null then course_published else exam_published end,
      'grade', case when absent then 'Absent' when total >= 70 then 'Distinction' when total >= 60 then 'Credit' when total >= 50 then 'Pass' else 'Fail' end) order by category, name)
  into n, ready, avg_, rows from final;
  select coalesce(nullif(trim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), p.full_name) into who from public.profiles p where p.id = me;
  if n = 0 then return jsonb_build_object('state', 'none', 'total', 0, 'published', 0, 'courses', '[]'::jsonb); end if;
  if ready < n then
    return jsonb_build_object('state', 'held', 'total', n, 'published', ready,
      'courses', (select jsonb_agg(jsonb_build_object('code', x->'code', 'name', x->'name', 'ready', x->'ready')) from jsonb_array_elements(rows) x));
  end if;
  return jsonb_build_object('state', 'ready', 'total', n, 'published', ready, 'courses', rows, 'average', avg_,
    'grade', case when avg_ >= 70 then 'Distinction' when avg_ >= 60 then 'Credit' when avg_ >= 50 then 'Pass' else 'Fail' end,
    'student', jsonb_build_object('name', who, 'student_id', coalesce(a.student_id, (select candidate_ref from public.portal_exam_candidates where user_id = me or email = v_email limit 1)),
      'intake', (select label from public.intakes where id = a.intake_id), 'admitted', a.admission_decision = 'approved'),
    'reference', 'AHR-' || upper(left(replace(coalesce(a.id, me)::text, '-', ''), 10)),
    'published_at', (select max((x->>'published_at')::timestamptz) from jsonb_array_elements(rows) x),
    'institution', public.portal_exam_slip_identity() - 'logo_path' - 'logo_mime');
end $$;
revoke all on function public.my_full_result() from public, anon;
grant execute on function public.my_full_result() to authenticated;

-- ---------- 5. accounts still on the old shared password ----------
do $$
declare u record; n int := 0;
begin
  for u in select au.id from auth.users au where not exists (select 1 from public.staff s where s.id = au.id)
      and (au.raw_user_meta_data->>'created_from' in ('exam_portal','internal_registration') or au.raw_user_meta_data->>'manual_import' = 'true') loop
    perform public.student_set_temporary_password(u.id);
  end loop;
  select count(*) into n from public.student_first_passwords;
  insert into public.audit_log(actor, actor_name, action, target, note) values (null, 'System', 'student.first_passwords', 'auth.users', n || ' office-registered student account(s) now use the registration ID as the first password');
end $$;
