-- 082_exam_retakes_warnings_history.sql
-- Retakes, supervision warning mode, automatic submission when time runs out, attempt history.
--
--  * retakes_allowed (0-5) per exam: extra attempts after the first. Staff can also allow one
--    student more attempts (portal_exam_grant_retake, extra_attempts 0-5). At most 11 attempts.
--  * Retakes start only while the exam is published and inside its opening and closing times.
--  * A retake is only possible when the previous attempt was submitted automatically (time ran
--    out or supervision) or voided by a marking decision. A candidate who submitted the exam
--    themselves cannot retake it unless an administrator grants one with a recorded reason
--    (for example, a candidate who submitted by mistake). Tutors cannot override this.
--  * retake_policy: which attempt counts for the result: 'highest' marked score or 'latest'.
--  * warning_action: 'flag' counts warnings and flags the attempt (the exam continues);
--    'submit' submits automatically once the limit is passed (the previous behaviour, kept for
--    exams that already existed). New exams default to 'flag'.
--  * Time limits: attempts submit automatically when the time runs out. The browser submits at
--    zero, and a database sweep every minute submits any attempt left open (closed browser).
--  * Every attempt is kept; candidates, students and staff see the attempt history.
--  * Supervision counts only essential incidents: leaving or switching the tab, leaving the
--    camera view, looking down or away for several seconds, another person in view, camera
--    off, copy/paste. Talking, background noise and leaving full screen are no longer warnings
--    (older pages may still send them; they are logged, not counted), and at most one warning
--    is counted in any 10 seconds (switching tabs used to count twice).
--  * Required questions: a question can be required, or the exam can require every answer.
--    A candidate cannot submit with a required answer missing; automatic submissions (time up,
--    supervision) still go through with whatever was saved.
--  * Retakes: retake_mode 'fresh' starts with empty answers; 'continue' restores the answers
--    (and uploaded document) of the previous attempt. When the previous attempt was submitted
--    without its required document, the retake always restores the answers so the candidate
--    only has to upload the document (and can still change answers before submitting).
--  * Integrity decisions: the marker reviews flags and records a decision per attempt:
--    cleared, warning (formal warning, no mark change), penalty (marks deducted) or void
--    (score 0), with a note; void can also allow a retake. The decision is audited.

alter table public.portal_exams
  add column if not exists retakes_allowed integer not null default 0 check (retakes_allowed between 0 and 5),
  add column if not exists retake_policy text not null default 'highest' check (retake_policy in ('highest','latest')),
  add column if not exists warning_action text not null default 'submit' check (warning_action in ('submit','flag'));
alter table public.portal_exams alter column warning_action set default 'flag';
alter table public.portal_exams
  add column if not exists all_required boolean not null default false,
  add column if not exists retake_mode text not null default 'fresh' check (retake_mode in ('fresh','continue'));
alter table public.portal_exam_questions add column if not exists required boolean not null default false;
alter table public.portal_exam_candidates
  add column if not exists extra_attempts integer not null default 0 check (extra_attempts between 0 and 5);
alter table public.portal_exam_attempts add column if not exists attempt_no integer not null default 1 check (attempt_no between 1 and 11);
alter table public.portal_exam_attempts drop constraint if exists portal_exam_attempts_candidate_id_key;
create unique index if not exists portal_exam_attempts_candidate_no on public.portal_exam_attempts(candidate_id, attempt_no);
create unique index if not exists portal_exam_attempts_one_live on public.portal_exam_attempts(candidate_id) where status = 'in_progress';
alter table public.portal_exam_attempts
  add column if not exists integrity_decision text check (integrity_decision in ('cleared','warning','penalty','void')),
  add column if not exists integrity_penalty numeric(10,2) check (integrity_penalty is null or integrity_penalty >= 0),
  add column if not exists integrity_note text check (integrity_note is null or length(integrity_note) <= 2000),
  add column if not exists integrity_by uuid references auth.users(id) on delete set null,
  add column if not exists integrity_by_name text,
  add column if not exists integrity_at timestamptz;

create or replace function public.portal_exam_attempts_allowed(p_candidate uuid)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select 1 + coalesce(e.retakes_allowed, 0) + coalesce(c.extra_attempts, 0)
  from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id where c.id = p_candidate
$$;

-- The attempt that counts: a live attempt first (when p_live), otherwise by the exam's policy.
create or replace function public.portal_exam_result_attempt(p_candidate uuid, p_live boolean)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select a.id from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id
  where a.candidate_id = p_candidate and (p_live or a.status <> 'in_progress')
  order by (p_live and a.status = 'in_progress') desc,
    case when e.retake_policy = 'highest' and a.status = 'graded' and not a.needs_marking then coalesce(a.final_score, 0) end desc nulls last,
    a.attempt_no desc
  limit 1
$$;

-- Administrator override for a candidate who submitted the exam themselves.
alter table public.portal_exam_candidates
  add column if not exists retake_override_at timestamptz,
  add column if not exists retake_override_by uuid,
  add column if not exists retake_override_by_name text,
  add column if not exists retake_override_reason text;

-- Whether the candidate's latest attempt allows a retake: submitted automatically, voided,
-- or an administrator granted a retake after that attempt was submitted.
create or replace function public.portal_exam_retake_eligible(p_candidate uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select a.status <> 'in_progress' and (a.auto_submitted or a.integrity_decision = 'void'
      or (c.retake_override_at is not null and c.retake_override_at >= coalesce(a.submitted_at, a.started_at)))
    from public.portal_exam_attempts a join public.portal_exam_candidates c on c.id = a.candidate_id
    where a.candidate_id = p_candidate order by a.attempt_no desc limit 1), false)
$$;
revoke all on function public.portal_exam_retake_eligible(uuid) from public, anon;
grant execute on function public.portal_exam_retake_eligible(uuid) to authenticated, service_role;

-- Attempt history for candidates: no answers; scores only once results are published.
create or replace function public.portal_exam_attempt_history(p_candidate uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'attempt_no', a.attempt_no, 'status', a.status, 'started_at', a.started_at, 'submitted_at', a.submitted_at,
      'auto_submitted', a.auto_submitted, 'auto_submit_reason', a.auto_submit_reason, 'warnings', a.proctor_warnings,
      'counts', a.id = public.portal_exam_result_attempt(p_candidate, false),
      'score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end,
      'max_score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end
    ) order by a.attempt_no), '[]'::jsonb)
  from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id where a.candidate_id = p_candidate
$$;
revoke all on function public.portal_exam_attempts_allowed(uuid) from public, anon;
revoke all on function public.portal_exam_result_attempt(uuid, boolean) from public, anon;
revoke all on function public.portal_exam_attempt_history(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_attempts_allowed(uuid) to authenticated, service_role;
grant execute on function public.portal_exam_result_attempt(uuid, boolean) to authenticated, service_role;
grant execute on function public.portal_exam_attempt_history(uuid) to service_role;

-- ---------- time limits: automatic submission ----------
create or replace function public.portal_exam_close_expired(p_exam uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n integer := 0;
begin
  if auth.uid() is not null and not public.portal_exam_can_manage(p_exam) then raise exception 'Exam access required'; end if;
  for r in select id from public.portal_exam_attempts
           where exam_id = p_exam and status = 'in_progress' and deadline_at + interval '2 minutes' < now() for update skip locked loop
    update public.portal_exam_attempts set status = 'submitted', submitted_at = deadline_at, auto_submitted = true,
      auto_submit_reason = coalesce(auto_submit_reason, 'Submitted automatically when the time ran out.'),
      session_hash = null, session_expires_at = null where id = r.id;
    perform public.portal_exam_recompute(r.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.portal_exam_close_expired(uuid) from public, anon;
grant execute on function public.portal_exam_close_expired(uuid) to authenticated, service_role;

create or replace function public.portal_exam_close_all_expired()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; n integer := 0;
begin
  for x in select distinct exam_id from public.portal_exam_attempts where status = 'in_progress' and deadline_at + interval '2 minutes' < now() loop
    n := n + public.portal_exam_close_expired(x.exam_id);
  end loop;
  return n;
end $$;
revoke all on function public.portal_exam_close_all_expired() from public, anon, authenticated;
grant execute on function public.portal_exam_close_all_expired() to service_role;
do $$ begin perform cron.unschedule('exam-auto-submit'); exception when others then null; end $$;
do $$ begin perform cron.schedule('exam-auto-submit', '* * * * *', 'select public.portal_exam_close_all_expired()');
exception when others then raise notice 'pg_cron is not available; attempts are still submitted when anyone opens the exam.'; end $$;

-- ---------- required questions ----------
create or replace function public.portal_exam_answered(v jsonb)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select v is not null and jsonb_typeof(v) <> 'null'
    and case jsonb_typeof(v) when 'string' then length(trim(v #>> '{}')) > 0 when 'array' then jsonb_array_length(v) > 0 else true end
$$;
create or replace function public.portal_exam_paper(p_attempt uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'attempt_id', a.id, 'status', a.status, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'server_now', now(),
    'answers', a.answers, 'document_name', a.document_name, 'document_size', a.document_size, 'candidate_name', c.full_name,
    'warnings', a.proctor_warnings,
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'course_code', e.course_code, 'instructions', e.instructions,
      'requirements', e.requirements, 'duration_minutes', e.duration_minutes, 'document_required', e.document_required,
      'document_instructions', e.document_instructions, 'allowed_file_types', e.allowed_file_types, 'max_file_mb', e.max_file_mb,
      'proctoring_enabled', e.proctoring_enabled, 'require_camera', e.require_camera, 'max_warnings', e.max_warnings,
      'warning_action', e.warning_action, 'all_required', e.all_required, 'retake_mode', e.retake_mode),
    'attempt_no', a.attempt_no,
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'marks', q.marks, 'required', e.all_required or q.required) order by o.ord)
      from jsonb_array_elements_text(a.question_order) with ordinality o(qid, ord) join public.portal_exam_questions q on q.id::text = o.qid), '[]'::jsonb))
  from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id join public.portal_exam_candidates c on c.id = a.candidate_id
  where a.id = p_attempt
$$;
create or replace function public.portal_exam_submit(p_session_hash text, p_answers jsonb, p_auto boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; late boolean; unanswered integer;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  late := now() > a.deadline_at + interval '30 seconds';
  if not late and p_answers is not null then
    update public.portal_exam_attempts set answers = public.portal_exam_clean_answers(a.id, p_answers) where id = a.id;
  end if;
  -- Required answers: only a submission the candidate makes themselves is checked.
  if not coalesce(p_auto, false) and not late then
    select count(*) into unanswered from public.portal_exam_questions q
     where q.exam_id = a.exam_id and (e.all_required or q.required)
       and not public.portal_exam_answered(coalesce(case when p_answers is not null then public.portal_exam_clean_answers(a.id, p_answers) end, a.answers) -> q.id::text);
    if unanswered > 0 then raise exception 'ANSWERS_REQUIRED %', unanswered; end if;
  end if;
  if e.document_required and a.document_path is null and not coalesce(p_auto, false) and not late then
    raise exception 'DOCUMENT_REQUIRED';
  end if;
  update public.portal_exam_attempts set status = 'submitted', submitted_at = least(now(), deadline_at + interval '30 seconds'),
    auto_submitted = coalesce(p_auto, false) or late, session_hash = null, session_expires_at = null, last_saved_at = now()
  where id = a.id;
  perform public.portal_exam_recompute(a.id);
  select * into a from public.portal_exam_attempts where id = a.id;
  return jsonb_build_object('submitted_at', a.submitted_at, 'auto_submitted', a.auto_submitted,
    'score', case when e.show_score_on_submit and not a.needs_marking then a.final_score end,
    'max_score', case when e.show_score_on_submit then a.max_score end,
    'needs_marking', a.needs_marking);
end $$;
do $$ declare f text; begin
  foreach f in array array['portal_exam_paper(uuid)', 'portal_exam_submit(text,jsonb,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------- starting an attempt or a retake ----------
create or replace function public.portal_exam_start(p_email text, p_ref text, p_exam uuid, p_session_hash text, p_ip_hash text, p_user_agent text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.portal_exam_candidates%rowtype; e public.portal_exams%rowtype; a public.portal_exam_attempts%rowtype;
  deadline timestamptz; qorder jsonb; used integer; last_no integer; allowed integer;
  prev public.portal_exam_attempts%rowtype; missing_doc boolean := false; carried boolean := false;
begin
  if p_session_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid session'; end if;
  select * into c from public.portal_exam_candidates where exam_id = p_exam and email = lower(trim(p_email)) and lower(candidate_ref) = lower(trim(p_ref)) for update;
  if not found then raise exception 'EXAM_NOT_ALLOWED'; end if;
  select * into e from public.portal_exams where id = p_exam;
  if e.status <> 'published' then raise exception 'EXAM_CLOSED'; end if;
  perform public.portal_exam_close_expired(p_exam);
  select * into a from public.portal_exam_attempts where candidate_id = c.id and status = 'in_progress' for update;
  if found then
    update public.portal_exam_attempts set session_hash = p_session_hash, session_expires_at = a.deadline_at + interval '10 minutes',
      ip_hash = coalesce(p_ip_hash, ip_hash), user_agent = left(coalesce(p_user_agent, user_agent), 300) where id = a.id;
    return public.portal_exam_paper(a.id) || jsonb_build_object('resumed', true, 'attempt_no', a.attempt_no, 'attempts_allowed', public.portal_exam_attempts_allowed(c.id));
  end if;
  select count(*), coalesce(max(attempt_no), 0) into used, last_no from public.portal_exam_attempts where candidate_id = c.id;
  allowed := public.portal_exam_attempts_allowed(c.id);
  if used >= allowed then raise exception 'EXAM_ALREADY_SUBMITTED'; end if;
  -- Retakes only follow an automatic submission or a voided attempt, never the candidate's own submission.
  if used > 0 and not public.portal_exam_retake_eligible(c.id) then raise exception 'EXAM_ALREADY_SUBMITTED'; end if;
  -- First attempts and retakes alike only start inside the exam's opening and closing times.
  if e.opens_at is not null and now() < e.opens_at then raise exception 'EXAM_NOT_OPEN'; end if;
  if e.closes_at is not null and now() >= e.closes_at then raise exception 'EXAM_CLOSED'; end if;
  deadline := now() + make_interval(mins => e.duration_minutes);
  if e.closes_at is not null and e.closes_at < deadline then deadline := e.closes_at; end if;
  select coalesce(jsonb_agg(q.id::text order by case when e.shuffle_questions then random() end, q.position, q.created_at), '[]'::jsonb) into qorder
  from public.portal_exam_questions q where q.exam_id = p_exam;
  insert into public.portal_exam_attempts(exam_id, candidate_id, attempt_no, session_hash, session_expires_at, deadline_at, question_order, ip_hash, user_agent, max_score)
  values (p_exam, c.id, last_no + 1, p_session_hash, deadline + interval '10 minutes', deadline, qorder, p_ip_hash, left(p_user_agent, 300),
    (select coalesce(sum(marks), 0) from public.portal_exam_questions where exam_id = p_exam))
  returning * into a;
  -- Retakes may continue from the previous attempt (always when its required document was missing).
  if last_no > 0 then
    select * into prev from public.portal_exam_attempts where candidate_id = c.id and attempt_no = last_no;
    missing_doc := e.document_required and prev.document_path is null;
    if e.retake_mode = 'continue' or missing_doc then
      update public.portal_exam_attempts set answers = public.portal_exam_clean_answers(a.id, prev.answers),
        document_path = case when e.retake_mode = 'continue' then prev.document_path end,
        document_name = case when e.retake_mode = 'continue' then prev.document_name end,
        document_size = case when e.retake_mode = 'continue' then prev.document_size end
      where id = a.id;
      carried := true;
    end if;
  end if;
  return public.portal_exam_paper(a.id) || jsonb_build_object('resumed', false, 'attempt_no', a.attempt_no, 'attempts_allowed', allowed,
    'carried_over', carried, 'document_missing_before', coalesce(missing_doc, false));
end $$;
revoke all on function public.portal_exam_start(text,text,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.portal_exam_start(text,text,uuid,text,text,text) to service_role;

-- ---------- staff: allow a student another attempt ----------
create or replace function public.portal_exam_grant_retake(p_candidate uuid, p_extra integer, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.portal_exam_candidates%rowtype; e public.portal_exams%rowtype; who text; override boolean := false;
begin
  select * into c from public.portal_exam_candidates where id = p_candidate for update;
  if not found or not public.portal_exam_can_manage(c.exam_id) then raise exception 'Candidate not found or not yours to manage.'; end if;
  if p_extra is null or p_extra < 0 or p_extra > 5 then raise exception 'Extra attempts must be between 0 and 5.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  if p_extra > c.extra_attempts and exists (select 1 from public.portal_exam_attempts where candidate_id = c.id) and not public.portal_exam_retake_eligible(c.id) then
    if not public.is_admin() then
      raise exception 'This candidate submitted the exam themselves. Only an administrator can grant a retake in this case.';
    end if;
    if length(btrim(coalesce(p_reason, ''))) < 5 then
      raise exception 'Give a reason for granting a retake to a candidate who submitted the exam themselves.';
    end if;
    override := true;
  end if;
  select * into e from public.portal_exams where id = c.exam_id;
  update public.portal_exam_candidates set extra_attempts = p_extra,
    retake_override_at = case when override then now() else retake_override_at end,
    retake_override_by = case when override then auth.uid() else retake_override_by end,
    retake_override_by_name = case when override then coalesce(who, 'Administrator') else retake_override_by_name end,
    retake_override_reason = case when override then btrim(p_reason) else retake_override_reason end
  where id = p_candidate;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), case when override then 'portal_exam_retake_override' else 'portal_exam_retake_granted' end, p_candidate::text,
    'Exam ' || c.exam_id::text || ': extra attempts set to ' || p_extra || case when override then '. Administrator override after the candidate submitted: ' || btrim(p_reason) else '' end);
  return jsonb_build_object('attempts_allowed', public.portal_exam_attempts_allowed(p_candidate),
    'attempts_used', (select count(*) from public.portal_exam_attempts where candidate_id = p_candidate),
    'window_open', e.status = 'published' and (e.closes_at is null or now() < e.closes_at));
end $$;
revoke all on function public.portal_exam_grant_retake(uuid, integer, text) from public, anon;
grant execute on function public.portal_exam_grant_retake(uuid, integer, text) to authenticated;

-- ---------- integrity decisions on flagged attempts ----------


-- Scores: marked total, then the integrity decision (penalty deducts marks, void scores 0).
create or replace function public.portal_exam_recompute(p_attempt uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; s jsonb; total numeric := 0; missing boolean := false; q record; v jsonb;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  s := public.portal_exam_autoscore(a.exam_id, a.answers);
  for q in select id from public.portal_exam_questions where exam_id = a.exam_id loop
    v := coalesce(a.manual_scores -> q.id::text, s->'auto_scores' -> q.id::text);
    if v is null then missing := true; else total := total + (v #>> '{}')::numeric; end if;
  end loop;
  if a.integrity_decision = 'void' then total := 0;
  elsif a.integrity_decision = 'penalty' then total := greatest(0, total - coalesce(a.integrity_penalty, 0)); end if;
  update public.portal_exam_attempts set auto_scores = s->'auto_scores', auto_score = (s->>'auto_score')::numeric,
    max_score = (s->>'max_score')::numeric, needs_marking = missing and coalesce(a.integrity_decision, '') <> 'void', final_score = total
  where id = p_attempt;
end $$;
revoke all on function public.portal_exam_recompute(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_recompute(uuid) to service_role;

create or replace function public.portal_exam_integrity_decision(p_attempt uuid, p_decision text, p_penalty numeric, p_note text, p_allow_retake boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; c public.portal_exam_candidates%rowtype; who text; note text := nullif(left(trim(coalesce(p_note, '')), 2000), '');
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  if not found or not public.portal_exam_can_manage(a.exam_id) then raise exception 'Submission not found or not yours to mark.'; end if;
  if a.status = 'in_progress' then raise exception 'Wait until the candidate has submitted.'; end if;
  if p_decision is not null and p_decision not in ('cleared','warning','penalty','void') then raise exception 'Unknown decision.'; end if;
  if p_decision = 'penalty' and (p_penalty is null or p_penalty <= 0 or p_penalty > coalesce(a.max_score, 0)) then
    raise exception 'Enter the marks to deduct (more than 0 and no more than the total marks).';
  end if;
  if p_decision in ('warning','penalty','void') and note is null then raise exception 'Add a short note explaining the decision.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  update public.portal_exam_attempts set integrity_decision = p_decision, integrity_penalty = case when p_decision = 'penalty' then p_penalty end,
    integrity_note = note, integrity_by = auth.uid(), integrity_by_name = coalesce(who, 'Staff'), integrity_at = now()
  where id = p_attempt;
  perform public.portal_exam_recompute(p_attempt);
  if p_decision = 'void' and coalesce(p_allow_retake, false) then
    select * into c from public.portal_exam_candidates where id = a.candidate_id for update;
    if (select count(*) from public.portal_exam_attempts where candidate_id = c.id) >= public.portal_exam_attempts_allowed(c.id) and c.extra_attempts < 5 then
      update public.portal_exam_candidates set extra_attempts = extra_attempts + 1 where id = c.id;
    end if;
  end if;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_integrity_decision', p_attempt::text,
    coalesce(p_decision, 'none') || coalesce(' -' || p_penalty::text, '') || coalesce(': ' || note, ''));
  return (select to_jsonb(x) - 'session_hash' - 'ip_hash' from public.portal_exam_attempts x where x.id = p_attempt);
end $$;
revoke all on function public.portal_exam_integrity_decision(uuid, text, numeric, text, boolean) from public, anon;
grant execute on function public.portal_exam_integrity_decision(uuid, text, numeric, text, boolean) to authenticated;

-- ---------- supervision warnings: flag or submit ----------
create or replace function public.portal_exam_proctor(p_session_hash text, p_kind text, p_detail jsonb, p_event_id text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; warn integer; done jsonb; label text;
  kinds constant text[] := array['tab_hidden','window_blur','fullscreen_exit','face_missing','multiple_faces','looking_away','looking_down','talking','noise','camera_off','copy_paste'];
  quiet constant text[] := array['talking','noise','fullscreen_exit'];
begin
  if p_event_id is not null and p_event_id !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'invalid event'; end if;
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  if p_kind = 'device_check' then
    update public.portal_exam_attempts set device_check = case when jsonb_typeof(p_detail) = 'object' and length(p_detail::text) <= 2000 then p_detail else '{}'::jsonb end where id = a.id;
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false, 'warning_action', e.warning_action);
  end if;
  if not (p_kind = any(kinds)) then raise exception 'invalid event'; end if;
  if not e.proctoring_enabled then
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false, 'warning_action', e.warning_action);
  end if;
  if p_event_id is not null and exists (select 1 from jsonb_array_elements(a.proctor_events) x where x->>'id' = p_event_id) then
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false, 'warning_action', e.warning_action, 'duplicate', true);
  end if;
  -- Not a warning: incidents that are no longer counted, or a second incident within 10 seconds.
  if p_kind = any(quiet) or exists (select 1 from jsonb_array_elements(a.proctor_events) x
       where coalesce((x->>'counted')::boolean, true) and (x->>'at')::timestamptz > now() - interval '10 seconds') then
    update public.portal_exam_attempts set proctor_events = (case when jsonb_array_length(proctor_events) >= 200 then proctor_events - 0 else proctor_events end)
      || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'kind', p_kind, 'label', 'Noted (not counted): ' || replace(p_kind, '_', ' '), 'warning', a.proctor_warnings, 'counted', false, 'id', p_event_id)))
    where id = a.id;
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false, 'counted', false, 'warning_action', e.warning_action);
  end if;
  warn := a.proctor_warnings + 1;
  label := case p_kind
    when 'tab_hidden' then 'Left the exam tab' when 'window_blur' then 'Switched to another window'
    when 'fullscreen_exit' then 'Left full screen' when 'face_missing' then 'Left the camera view (stood up or moved away)'
    when 'looking_down' then 'Looking down, away from the screen'
    when 'multiple_faces' then 'More than one person in view' when 'looking_away' then 'Looking away from the screen'
    when 'talking' then 'Talking detected' when 'noise' then 'Background noise or voices' when 'camera_off' then 'Camera turned off or blocked'
    else 'Copy or paste attempted' end;
  update public.portal_exam_attempts set proctor_warnings = warn,
    proctor_events = (case when jsonb_array_length(proctor_events) >= 200 then proctor_events - 0 else proctor_events end)
      || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'kind', p_kind, 'label', label, 'warning', warn, 'counted', true, 'id', p_event_id)))
  where id = a.id;
  if warn > e.max_warnings and e.warning_action = 'submit' then
    update public.portal_exam_attempts set auto_submit_reason = 'Submitted automatically after ' || warn || ' supervision warnings (last: ' || lower(label) || ').' where id = a.id;
    done := public.portal_exam_submit(p_session_hash, null, true);
    return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', true, 'label', label, 'result', done);
  end if;
  -- "flag" mode: warnings are counted and the attempt is flagged for the marker; the exam continues.
  return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', false, 'label', label, 'counted', true,
    'warning_action', e.warning_action, 'flagged', warn > e.max_warnings);
end $$;

-- ---------- candidate views use the attempt that counts, with history ----------
create or replace function public.portal_exam_candidate_exams(p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb; who text;
begin
  select c.full_name into who from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
  where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) and e.status in ('published','closed') limit 1;
  if who is null then return null; end if;
  perform public.portal_exam_close_expired(c.exam_id) from public.portal_exam_candidates c
   where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref));
  select coalesce(jsonb_agg(x order by x.opens_at nulls first, x.title), '[]'::jsonb) into out from (
    select e.id, e.title, e.course_code, co.name course_name, e.instructions, e.requirements, e.duration_minutes, e.opens_at, e.closes_at,
      e.status, e.document_required, e.document_instructions, e.allowed_file_types, e.max_file_mb,
      e.proctoring_enabled, e.require_camera, e.max_warnings,
      (select count(*) from public.portal_exam_questions q where q.exam_id = e.id) question_count,
      (select coalesce(sum(marks), 0) from public.portal_exam_questions q where q.exam_id = e.id) total_marks,
      a.status attempt_status, a.submitted_at, a.deadline_at,
      case when e.show_score_on_submit and a.status in ('submitted','graded') and not a.needs_marking then a.final_score end score,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end graded_score,
      case when e.results_published_at is not null and a.status = 'graded' then a.feedback end feedback,
      (e.results_published_at is not null and a.status = 'graded' and not a.needs_marking) result_ready,
      a.attempt_no, e.retakes_allowed, e.retake_policy, e.warning_action,
      (select count(*) from public.portal_exam_attempts x where x.candidate_id = c.id) attempts_used,
      public.portal_exam_attempts_allowed(c.id) attempts_allowed,
      (a.id is not null and a.status <> 'in_progress' and e.status = 'published'
        and (select count(*) from public.portal_exam_attempts x where x.candidate_id = c.id) < public.portal_exam_attempts_allowed(c.id)
        and public.portal_exam_retake_eligible(c.id)
        and (e.opens_at is null or now() >= e.opens_at) and (e.closes_at is null or now() < e.closes_at)) can_retake,
      public.portal_exam_attempt_history(c.id) history
    from public.portal_exam_candidates c
    join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.courses co on co.code = e.course_code
    left join public.portal_exam_attempts a on a.id = public.portal_exam_result_attempt(c.id, true)
    where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref))
  ) x;
  return jsonb_build_object('name', who, 'exams', out, 'server_now', now());
end $$;

create or replace function public.portal_exam_results(p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; ref text; out jsonb;
begin
  select c.full_name, c.candidate_ref into who, ref from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
  where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) and e.status in ('published','closed') limit 1;
  if who is null then return null; end if;
  select coalesce(jsonb_agg(x order by x.submitted_at desc nulls last, x.title), '[]'::jsonb) into out from (
    select e.id, e.title, e.course_code, co.name course_name, a.submitted_at, a.auto_submitted, a.attempt_no,
      (select count(*) from public.portal_exam_attempts x where x.candidate_id = c.id) attempts_used, e.retake_policy,
      public.portal_exam_attempt_history(c.id) history,
      case
        when a.id is null then 'not_started'
        when a.status = 'in_progress' then 'in_progress'
        when e.results_published_at is null or a.status <> 'graded' or a.needs_marking then 'being_marked'
        else 'published' end state,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then jsonb_build_object(
        'score', a.final_score, 'max_score', a.max_score,
        'percent', case when coalesce(a.max_score, 0) > 0 then round(a.final_score * 100 / a.max_score, 1) end,
        'pass_mark', e.pass_mark,
        'passed', case when e.pass_mark is null then null else a.final_score >= e.pass_mark end,
        'feedback', a.feedback, 'marked_by', a.graded_by_name, 'graded_at', a.graded_at,
        'published_at', e.results_published_at,
        'slip_ref', 'AHX-' || upper(left(replace(a.id::text, '-', ''), 10)),
        'sections', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'questions', s.n, 'marks', s.available, 'score', s.scored) order by s.kind)
          from (select q.kind, count(*) n, sum(q.marks) available,
                  sum(coalesce((a.manual_scores ->> q.id::text)::numeric, (a.auto_scores ->> q.id::text)::numeric, 0)) scored
                from public.portal_exam_questions q where q.exam_id = e.id group by q.kind) s)
      ) end result
    from public.portal_exam_candidates c
    join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.courses co on co.code = e.course_code
    left join public.portal_exam_attempts a on a.id = public.portal_exam_result_attempt(c.id, false)
    where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref))
  ) x;
  return jsonb_build_object('name', who, 'candidate_ref', ref, 'exams', out, 'server_now', now());
end $$;
revoke all on function public.portal_exam_candidate_exams(text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_candidate_exams(text, text) to service_role;
revoke all on function public.portal_exam_results(text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_results(text, text) to service_role;
revoke all on function public.portal_exam_proctor(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.portal_exam_proctor(text, text, jsonb, text) to service_role;

-- ---------- dashboards ----------
create or replace function public.portal_exam_analytics()
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with ex as (
    select e.id, e.title, e.course_code, c.name as course_name, c.category, e.status, e.created_by,
           e.created_by_name, e.pass_mark, e.results_published_at, e.proctoring_enabled, e.created_at,
           e.opens_at, e.closes_at, e.duration_minutes, e.retakes_allowed, e.warning_action, e.intake_id, it.label as intake_label,
           case when e.status = 'draft' then 'draft'
                when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
                when e.opens_at is not null and e.opens_at > now() then 'scheduled'
                else 'active' end as phase
    from public.portal_exams e left join public.courses c on c.code = e.course_code
    left join public.intakes it on it.id = e.intake_id
  ), cand as (
    select exam_id, count(*) as n,
      count(*) filter (where enrolment in ('enrolled','registered')) as enrolled,
      count(*) filter (where enrolment = 'registered') as registered,
      count(*) filter (where enrolment = 'other_course') as other_course,
      count(*) filter (where enrolment in ('applicant','external')) as not_enrolled
    from public.portal_exam_candidates where exam_id in (select id from ex) group by exam_id
  ), att as (
    select a.exam_id,
      count(*) as started,
      count(*) filter (where a.status <> 'in_progress') as submitted,
      count(*) filter (where a.status <> 'in_progress' and (a.status = 'submitted' or a.needs_marking)) as to_mark,
      count(*) filter (where a.status = 'graded' and not a.needs_marking) as marked,
      round(avg(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then a.final_score * 100 / a.max_score end), 1) as avg_pct,
      max(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then round(a.final_score * 100 / a.max_score, 1) end) as high_pct,
      min(case when a.status = 'graded' and not a.needs_marking and a.max_score > 0 then round(a.final_score * 100 / a.max_score, 1) end) as low_pct,
      count(*) filter (where a.status = 'graded' and not a.needs_marking and e.pass_mark is not null) as pass_den,
      count(*) filter (where a.status = 'graded' and not a.needs_marking and e.pass_mark is not null and a.final_score >= e.pass_mark) as passed,
      count(*) filter (where a.proctor_warnings > 0) as flagged,
      count(*) filter (where a.auto_submit_reason is not null) as auto_submitted,
      count(*) filter (where a.auto_submit_reason like '%time ran out%') as time_up
    from public.portal_exam_attempts a join ex e on e.id = a.exam_id
    where a.id = public.portal_exam_result_attempt(a.candidate_id, true)
    group by a.exam_id
  ), tries as (
    select exam_id, count(*) as attempts, count(*) filter (where attempt_no > 1) as retakes
    from public.portal_exam_attempts where exam_id in (select id from ex) group by exam_id
  )
  select jsonb_build_object('generated_at', now(), 'exams', coalesce(jsonb_agg(jsonb_build_object(
      'id', ex.id, 'title', ex.title, 'course_code', ex.course_code, 'course_name', ex.course_name, 'category', ex.category,
      'status', ex.status, 'created_by_name', ex.created_by_name, 'mine', ex.created_by = auth.uid(),
      'results_published', ex.results_published_at is not null, 'supervised', ex.proctoring_enabled, 'created_at', ex.created_at,
      'opens_at', ex.opens_at, 'closes_at', ex.closes_at, 'duration_minutes', ex.duration_minutes, 'phase', ex.phase,
      'candidates', coalesce(cand.n, 0), 'attempts', coalesce(tries.attempts, 0), 'retakes', coalesce(tries.retakes, 0), 'time_up', coalesce(att.time_up, 0),
      'retakes_allowed', ex.retakes_allowed, 'warning_action', ex.warning_action, 'enrolled_candidates', coalesce(cand.enrolled, 0), 'registered_candidates', coalesce(cand.registered, 0),
      'intake_id', ex.intake_id, 'intake_label', ex.intake_label,
      'other_course_candidates', coalesce(cand.other_course, 0), 'not_enrolled_candidates', coalesce(cand.not_enrolled, 0), 'started', coalesce(att.started, 0), 'submitted', coalesce(att.submitted, 0),
      'to_mark', coalesce(att.to_mark, 0), 'marked', coalesce(att.marked, 0), 'avg_pct', att.avg_pct,
      'high_pct', att.high_pct, 'low_pct', att.low_pct, 'pass_den', coalesce(att.pass_den, 0), 'passed', coalesce(att.passed, 0),
      'flagged', coalesce(att.flagged, 0), 'auto_submitted', coalesce(att.auto_submitted, 0)
    ) order by ex.created_at desc), '[]'::jsonb))
  from ex left join cand on cand.exam_id = ex.id left join att on att.exam_id = ex.id left join tries on tries.exam_id = ex.id
$$;
revoke all on function public.portal_exam_analytics() from public, anon;
grant execute on function public.portal_exam_analytics() to authenticated;

create or replace function public.student_portal_exams()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'exam_id', e.id, 'title', e.title, 'course_code', e.course_code, 'course_name', co.name, 'intake_label', it.label,
      'opens_at', e.opens_at, 'closes_at', e.closes_at, 'duration_minutes', e.duration_minutes,
      'status', e.status, 'candidate_ref', c.candidate_ref, 'enrolment', c.enrolment,
      'attempt_no', a.attempt_no, 'attempts_used', (select count(*) from public.portal_exam_attempts x where x.candidate_id = c.id),
      'attempts_allowed', public.portal_exam_attempts_allowed(c.id), 'retake_eligible', public.portal_exam_retake_eligible(c.id),
      'attempt_status', a.status, 'submitted_at', a.submitted_at,
      'results_published', e.results_published_at is not null,
      'score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end,
      'max_score', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.max_score end,
      'passed', case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking and e.pass_mark is not null then a.final_score >= e.pass_mark end
    ) order by coalesce(e.opens_at, e.created_at) desc), '[]'::jsonb)
  from public.portal_exam_candidates c
  join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
  left join public.courses co on co.code = e.course_code
  left join public.intakes it on it.id = e.intake_id
  left join public.portal_exam_attempts a on a.id = public.portal_exam_result_attempt(c.id, true)
  where auth.uid() is not null and c.user_id = auth.uid()
$$;
revoke all on function public.student_portal_exams() from public, anon;
grant execute on function public.student_portal_exams() to authenticated;
