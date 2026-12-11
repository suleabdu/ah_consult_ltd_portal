-- Exam Portal (/exams).
-- Tutors build exams (questions, marks, time allowed, opening window, document
-- upload requirement), add the candidates who may sit them (name, email and ID)
-- and publish. Candidates open /exams, sign in with their email and ID, and sit
-- the exam against a server-controlled timer. Submissions are reviewed and
-- graded by the tutor who created the exam and by Academic Coordinators and
-- administrators.
--
-- Candidates have no Supabase account: every candidate action goes through the
-- exam-portal Edge Function, which calls the service-role-only functions below.
-- Correct answers are never returned to candidates.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.portal_exams (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 200),
  course_code text references public.courses(code) on delete set null on update cascade,
  instructions text check (instructions is null or length(instructions) <= 8000),
  requirements text check (requirements is null or length(requirements) <= 4000),
  duration_minutes integer not null default 60 check (duration_minutes between 1 and 600),
  opens_at timestamptz,
  closes_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','closed')),
  document_required boolean not null default false,
  document_instructions text check (document_instructions is null or length(document_instructions) <= 2000),
  allowed_file_types text[] not null default array['pdf','docx','jpg','png']
    check (allowed_file_types <@ array['pdf','docx','doc','xlsx','pptx','jpg','jpeg','png','zip','dwg','txt']::text[] and cardinality(allowed_file_types) >= 1),
  max_file_mb integer not null default 10 check (max_file_mb between 1 and 25),
  shuffle_questions boolean not null default false,
  show_score_on_submit boolean not null default false,
  pass_mark numeric(8,2) check (pass_mark is null or pass_mark >= 0),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_by_name text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint portal_exams_window check (opens_at is null or closes_at is null or closes_at > opens_at)
);
create index if not exists portal_exams_created_by_idx on public.portal_exams(created_by);
create index if not exists portal_exams_status_idx on public.portal_exams(status);

create table if not exists public.portal_exam_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.portal_exams(id) on delete cascade,
  position integer not null default 0,
  kind text not null check (kind in ('single','multiple','true_false','short','essay')),
  prompt text not null check (length(trim(prompt)) between 1 and 5000),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 12),
  correct jsonb check (correct is null or jsonb_typeof(correct) = 'array'),
  marks numeric(8,2) not null default 1 check (marks > 0 and marks <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists portal_exam_questions_exam_idx on public.portal_exam_questions(exam_id, position);

create table if not exists public.portal_exam_candidates (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.portal_exams(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 160),
  email text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' and length(email) <= 254),
  candidate_ref text not null check (length(trim(candidate_ref)) between 2 and 64),
  added_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (exam_id, email)
);
create index if not exists portal_exam_candidates_login_idx on public.portal_exam_candidates(email, lower(candidate_ref));

create table if not exists public.portal_exam_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.portal_exams(id) on delete cascade,
  candidate_id uuid not null unique references public.portal_exam_candidates(id) on delete cascade,
  session_hash text,
  session_expires_at timestamptz,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','graded')),
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  last_saved_at timestamptz,
  submitted_at timestamptz,
  auto_submitted boolean not null default false,
  question_order jsonb not null default '[]'::jsonb,
  answers jsonb not null default '{}'::jsonb,
  document_path text,
  document_name text,
  document_size integer,
  auto_scores jsonb not null default '{}'::jsonb,
  manual_scores jsonb not null default '{}'::jsonb,
  auto_score numeric(10,2),
  final_score numeric(10,2),
  max_score numeric(10,2),
  needs_marking boolean not null default false,
  feedback text check (feedback is null or length(feedback) <= 5000),
  graded_by uuid,
  graded_by_name text,
  graded_at timestamptz,
  ip_hash text,
  user_agent text
);
create index if not exists portal_exam_attempts_exam_idx on public.portal_exam_attempts(exam_id, status);
create unique index if not exists portal_exam_attempts_session_idx on public.portal_exam_attempts(session_hash) where session_hash is not null;

-- ---------------------------------------------------------------------------
-- 2. Access rules
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_staff()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.has_role('administrator','academic','tutor'), false)
$$;
create or replace function public.portal_exam_coordinator()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.has_role('administrator','academic'), false)
$$;
create or replace function public.portal_exam_can_manage(p_exam uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.portal_exams e
    where e.id = p_exam and (public.portal_exam_coordinator() or (e.created_by = auth.uid() and public.portal_exam_staff())))
$$;
-- Storage object names are <exam id>/<attempt id>/<file>.
create or replace function public.portal_exam_can_read_object(p_name text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare first_part text := split_part(coalesce(p_name, ''), '/', 1);
begin
  if first_part !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.portal_exam_can_manage(first_part::uuid);
end $$;
revoke all on function public.portal_exam_staff() from public, anon;
revoke all on function public.portal_exam_coordinator() from public, anon;
revoke all on function public.portal_exam_can_manage(uuid) from public, anon;
revoke all on function public.portal_exam_can_read_object(text) from public, anon;
grant execute on function public.portal_exam_staff() to authenticated, service_role;
grant execute on function public.portal_exam_coordinator() to authenticated, service_role;
grant execute on function public.portal_exam_can_manage(uuid) to authenticated, service_role;
grant execute on function public.portal_exam_can_read_object(text) to authenticated, service_role;

alter table public.portal_exams enable row level security;
alter table public.portal_exam_questions enable row level security;
alter table public.portal_exam_candidates enable row level security;
alter table public.portal_exam_attempts enable row level security;
revoke all on public.portal_exams, public.portal_exam_questions, public.portal_exam_candidates, public.portal_exam_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.portal_exams, public.portal_exam_questions, public.portal_exam_candidates to authenticated;
grant select on public.portal_exam_attempts to authenticated;

drop policy if exists portal_exams_read on public.portal_exams;
-- Exam rows are checked on their own columns (not via a lookup), so a row that
-- is being inserted or updated can be returned to its creator in the same statement.
create policy portal_exams_read on public.portal_exams for select to authenticated
  using (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff()));
drop policy if exists portal_exams_insert on public.portal_exams;
create policy portal_exams_insert on public.portal_exams for insert to authenticated
  with check (public.portal_exam_staff() and created_by = auth.uid() and status = 'draft');
drop policy if exists portal_exams_update on public.portal_exams;
create policy portal_exams_update on public.portal_exams for update to authenticated
  using (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff()))
  with check (public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff()));
drop policy if exists portal_exams_delete on public.portal_exams;
create policy portal_exams_delete on public.portal_exams for delete to authenticated
  using ((public.portal_exam_coordinator() or (created_by = auth.uid() and public.portal_exam_staff()))
    and not exists (select 1 from public.portal_exam_attempts a where a.exam_id = portal_exams.id));

drop policy if exists portal_exam_questions_all on public.portal_exam_questions;
create policy portal_exam_questions_all on public.portal_exam_questions for all to authenticated
  using (public.portal_exam_can_manage(exam_id)) with check (public.portal_exam_can_manage(exam_id));
drop policy if exists portal_exam_candidates_all on public.portal_exam_candidates;
create policy portal_exam_candidates_all on public.portal_exam_candidates for all to authenticated
  using (public.portal_exam_can_manage(exam_id)) with check (public.portal_exam_can_manage(exam_id));
drop policy if exists portal_exam_attempts_read on public.portal_exam_attempts;
create policy portal_exam_attempts_read on public.portal_exam_attempts for select to authenticated
  using (public.portal_exam_can_manage(exam_id));

-- Keep ownership honest and protect sat exams.
create or replace function public.portal_exam_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := coalesce((select full_name from public.staff where id = new.created_by), new.created_by_name);
    new.status := 'draft'; new.published_at := null;
  else
    new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
    -- Status changes go through portal_exam_set_status so publishing is validated.
    if new.status is distinct from old.status and coalesce(current_setting('ahct.portal_exam_status', true), '') <> 'on' then
      new.status := old.status; new.published_at := old.published_at;
    end if;
    if exists (select 1 from public.portal_exam_attempts a where a.exam_id = old.id) and
       (new.duration_minutes is distinct from old.duration_minutes or new.shuffle_questions is distinct from old.shuffle_questions) then
      raise exception 'The time allowed cannot change after candidates have started this exam.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists portal_exams_guard on public.portal_exams;
create trigger portal_exams_guard before insert or update on public.portal_exams for each row execute function public.portal_exam_guard();

create or replace function public.portal_exam_questions_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare target uuid := coalesce(new.exam_id, old.exam_id); kind_value text; opts jsonb; corr jsonb; n integer;
begin
  if exists (select 1 from public.portal_exam_attempts a where a.exam_id = target)
     or (tg_op = 'UPDATE' and old.exam_id is distinct from new.exam_id) then
    raise exception 'Questions are locked because candidates have already started this exam.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  kind_value := new.kind; opts := coalesce(new.options, '[]'::jsonb); corr := new.correct;
  if kind_value = 'true_false' then opts := '["True","False"]'::jsonb; end if;
  n := jsonb_array_length(opts);
  if kind_value in ('single','multiple','true_false') then
    if n < 2 then raise exception 'Choice questions need at least two options.'; end if;
    if exists (select 1 from jsonb_array_elements(opts) o where jsonb_typeof(o) <> 'string' or length(trim(o #>> '{}')) not between 1 and 500) then
      raise exception 'Each option must be 1 to 500 characters.';
    end if;
    if corr is not null and exists (select 1 from jsonb_array_elements(corr) c where jsonb_typeof(c) <> 'number' or (c #>> '{}')::numeric not between 0 and n - 1) then
      raise exception 'The correct answer must be one of the options.';
    end if;
    if corr is not null and kind_value <> 'multiple' and jsonb_array_length(corr) > 1 then
      raise exception 'Choose only one correct answer for this question type.';
    end if;
  elsif kind_value = 'short' then
    opts := '[]'::jsonb;
    if corr is not null and exists (select 1 from jsonb_array_elements(corr) c where jsonb_typeof(c) <> 'string' or length(c #>> '{}') > 300) then
      raise exception 'Accepted answers must be text of up to 300 characters.';
    end if;
  else
    opts := '[]'::jsonb; corr := null;
  end if;
  if corr is not null and jsonb_array_length(corr) = 0 then corr := null; end if;
  new.options := opts; new.correct := corr;
  return new;
end $$;
drop trigger if exists portal_exam_questions_guard on public.portal_exam_questions;
create trigger portal_exam_questions_guard before insert or update or delete on public.portal_exam_questions
  for each row execute function public.portal_exam_questions_guard();

create or replace function public.portal_exam_candidates_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op in ('UPDATE','DELETE') and exists (select 1 from public.portal_exam_attempts a where a.candidate_id = old.id) then
    raise exception 'This candidate has already started the exam and cannot be changed or removed.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := lower(trim(new.email)); new.full_name := trim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
  new.candidate_ref := trim(new.candidate_ref);
  return new;
end $$;
drop trigger if exists portal_exam_candidates_guard on public.portal_exam_candidates;
create trigger portal_exam_candidates_guard before insert or update or delete on public.portal_exam_candidates
  for each row execute function public.portal_exam_candidates_guard();

revoke all on function public.portal_exam_guard() from public, anon, authenticated;
revoke all on function public.portal_exam_questions_guard() from public, anon, authenticated;
revoke all on function public.portal_exam_candidates_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Scoring (shared by submission and grading)
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_norm(p text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;

-- Returns {auto_scores, auto_score, max_score, needs_marking}. A null score
-- means the question needs a person to mark it.
create or replace function public.portal_exam_autoscore(p_exam uuid, p_answers jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q record; ans jsonb; got numeric; scores jsonb := '{}'::jsonb; total numeric := 0; maxs numeric := 0; manual boolean := false;
begin
  for q in select * from public.portal_exam_questions where exam_id = p_exam order by position, created_at loop
    maxs := maxs + q.marks; ans := p_answers -> q.id::text; got := null;
    if q.kind in ('single','true_false') and q.correct is not null then
      got := case when ans is not null and jsonb_typeof(ans) = 'number' and q.correct @> jsonb_build_array(ans) then q.marks else 0 end;
    elsif q.kind = 'multiple' and q.correct is not null then
      got := case when ans is not null and jsonb_typeof(ans) = 'array' and ans @> q.correct and q.correct @> ans then q.marks else 0 end;
    elsif q.kind = 'short' and q.correct is not null then
      got := case when ans is not null and jsonb_typeof(ans) = 'string' and exists (
        select 1 from jsonb_array_elements_text(q.correct) c where public.portal_exam_norm(c) = public.portal_exam_norm(ans #>> '{}')) then q.marks else 0 end;
    else
      -- Essays, and short answers without an answer key, are marked by a person;
      -- an unanswered question scores 0 without needing a marker.
      if ans is null or (jsonb_typeof(ans) = 'string' and trim(ans #>> '{}') = '') then got := 0; else manual := true; end if;
    end if;
    if got is not null then scores := scores || jsonb_build_object(q.id::text, got); total := total + got; end if;
  end loop;
  return jsonb_build_object('auto_scores', scores, 'auto_score', total, 'max_score', maxs, 'needs_marking', manual);
end $$;
revoke all on function public.portal_exam_autoscore(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.portal_exam_autoscore(uuid, jsonb) to service_role;

-- Final score = per-question manual mark where given, otherwise the automatic mark.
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
  update public.portal_exam_attempts set auto_scores = s->'auto_scores', auto_score = (s->>'auto_score')::numeric,
    max_score = (s->>'max_score')::numeric, needs_marking = missing, final_score = total
  where id = p_attempt;
end $$;
revoke all on function public.portal_exam_recompute(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_recompute(uuid) to service_role;

-- Close attempts whose time ran out without a submission (the answers saved so
-- far are kept and marked as automatically submitted).
create or replace function public.portal_exam_close_expired(p_exam uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; n integer := 0;
begin
  if auth.uid() is not null and not public.portal_exam_can_manage(p_exam) then raise exception 'Exam access required'; end if;
  for r in select id from public.portal_exam_attempts
           where exam_id = p_exam and status = 'in_progress' and deadline_at + interval '2 minutes' < now() for update skip locked loop
    update public.portal_exam_attempts set status = 'submitted', submitted_at = deadline_at, auto_submitted = true,
      session_hash = null, session_expires_at = null where id = r.id;
    perform public.portal_exam_recompute(r.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.portal_exam_close_expired(uuid) from public, anon;
grant execute on function public.portal_exam_close_expired(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Staff actions
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_set_status(p_exam uuid, p_status text)
returns public.portal_exams language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; who text;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You can only manage exams you created.'; end if;
  if p_status not in ('draft','published','closed') then raise exception 'Unknown exam status'; end if;
  select * into e from public.portal_exams where id = p_exam for update;
  if p_status = 'published' then
    if not exists (select 1 from public.portal_exam_questions where exam_id = p_exam) then raise exception 'Add at least one question before publishing.'; end if;
    if not exists (select 1 from public.portal_exam_candidates where exam_id = p_exam) then raise exception 'Add at least one candidate before publishing.'; end if;
    if e.closes_at is not null and e.closes_at <= now() then raise exception 'The closing time has already passed. Change it before publishing.'; end if;
    if exists (select 1 from public.portal_exam_questions where exam_id = p_exam and kind in ('single','multiple','true_false') and correct is null) then
      raise exception 'Every multiple-choice and true/false question needs a correct answer before publishing.';
    end if;
  end if;
  if p_status = 'draft' and exists (select 1 from public.portal_exam_attempts where exam_id = p_exam) then
    raise exception 'Candidates have started this exam. Close it instead of returning it to draft.';
  end if;
  perform set_config('ahct.portal_exam_status', 'on', true);
  update public.portal_exams set status = p_status,
    published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end
  where id = p_exam returning * into e;
  perform set_config('ahct.portal_exam_status', '', true);
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_' || p_status, p_exam::text, e.title);
  return e;
end $$;
revoke all on function public.portal_exam_set_status(uuid, text) from public, anon;
grant execute on function public.portal_exam_set_status(uuid, text) to authenticated;

-- p_scores: {"<question id>": mark, ...} for questions the marker scores or overrides.
create or replace function public.portal_exam_grade(p_attempt uuid, p_scores jsonb, p_feedback text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; k text; v jsonb; m numeric; clean jsonb := '{}'::jsonb; who text;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  if not found or not public.portal_exam_can_manage(a.exam_id) then raise exception 'Submission not found or not yours to mark.'; end if;
  if a.status = 'in_progress' then raise exception 'This candidate has not submitted yet.'; end if;
  if p_scores is null or jsonb_typeof(p_scores) <> 'object' then raise exception 'Scores are required.'; end if;
  for k, v in select * from jsonb_each(p_scores) loop
    select marks into m from public.portal_exam_questions where id::text = k and exam_id = a.exam_id;
    if m is null then raise exception 'A score refers to a question that is not in this exam.'; end if;
    if v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and trim(v #>> '{}') = '') then continue; end if;
    if jsonb_typeof(v) not in ('number','string') or (v #>> '{}') !~ '^\d+(\.\d{1,2})?$' or (v #>> '{}')::numeric > m then
      raise exception 'Each mark must be between 0 and the marks available for that question.';
    end if;
    clean := clean || jsonb_build_object(k, (v #>> '{}')::numeric);
  end loop;
  select full_name into who from public.staff where id = auth.uid();
  update public.portal_exam_attempts set manual_scores = clean, feedback = nullif(left(trim(coalesce(p_feedback, '')), 5000), ''),
    graded_by = auth.uid(), graded_by_name = coalesce(who, 'Staff'), graded_at = now(), status = 'graded'
  where id = p_attempt;
  perform public.portal_exam_recompute(p_attempt);
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), 'portal_exam_graded', p_attempt::text, 'Exam ' || a.exam_id::text);
  return (select to_jsonb(x) - 'session_hash' - 'ip_hash' from public.portal_exam_attempts x where x.id = p_attempt);
end $$;
revoke all on function public.portal_exam_grade(uuid, jsonb, text) from public, anon;
grant execute on function public.portal_exam_grade(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Candidate actions (service role only, called by the exam-portal function)
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_candidate_exams(p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb; who text;
begin
  select c.full_name into who from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
  where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) and e.status in ('published','closed') limit 1;
  if who is null then return null; end if;
  select coalesce(jsonb_agg(x order by x.opens_at nulls first, x.title), '[]'::jsonb) into out from (
    select e.id, e.title, e.course_code, co.name course_name, e.instructions, e.requirements, e.duration_minutes, e.opens_at, e.closes_at,
      e.status, e.document_required, e.document_instructions, e.allowed_file_types, e.max_file_mb,
      (select count(*) from public.portal_exam_questions q where q.exam_id = e.id) question_count,
      (select coalesce(sum(marks), 0) from public.portal_exam_questions q where q.exam_id = e.id) total_marks,
      a.status attempt_status, a.submitted_at, a.deadline_at,
      case when e.show_score_on_submit and a.status in ('submitted','graded') and not a.needs_marking then a.final_score end score,
      case when a.status = 'graded' then a.final_score end graded_score,
      case when a.status = 'graded' then a.feedback end feedback
    from public.portal_exam_candidates c
    join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.courses co on co.code = e.course_code
    left join public.portal_exam_attempts a on a.candidate_id = c.id
    where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref))
  ) x;
  return jsonb_build_object('name', who, 'exams', out, 'server_now', now());
end $$;

create or replace function public.portal_exam_paper(p_attempt uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'attempt_id', a.id, 'status', a.status, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'server_now', now(),
    'answers', a.answers, 'document_name', a.document_name, 'document_size', a.document_size, 'candidate_name', c.full_name,
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'course_code', e.course_code, 'instructions', e.instructions,
      'requirements', e.requirements, 'duration_minutes', e.duration_minutes, 'document_required', e.document_required,
      'document_instructions', e.document_instructions, 'allowed_file_types', e.allowed_file_types, 'max_file_mb', e.max_file_mb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'marks', q.marks) order by o.ord)
      from jsonb_array_elements_text(a.question_order) with ordinality o(qid, ord) join public.portal_exam_questions q on q.id::text = o.qid), '[]'::jsonb))
  from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id join public.portal_exam_candidates c on c.id = a.candidate_id
  where a.id = p_attempt
$$;

create or replace function public.portal_exam_start(p_email text, p_ref text, p_exam uuid, p_session_hash text, p_ip_hash text, p_user_agent text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.portal_exam_candidates%rowtype; e public.portal_exams%rowtype; a public.portal_exam_attempts%rowtype; deadline timestamptz; qorder jsonb;
begin
  if p_session_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid session'; end if;
  select * into c from public.portal_exam_candidates where exam_id = p_exam and email = lower(trim(p_email)) and lower(candidate_ref) = lower(trim(p_ref));
  if not found then raise exception 'EXAM_NOT_ALLOWED'; end if;
  select * into e from public.portal_exams where id = p_exam;
  if e.status <> 'published' then raise exception 'EXAM_CLOSED'; end if;
  perform public.portal_exam_close_expired(p_exam);
  select * into a from public.portal_exam_attempts where candidate_id = c.id for update;
  if found then
    if a.status <> 'in_progress' then raise exception 'EXAM_ALREADY_SUBMITTED'; end if;
    update public.portal_exam_attempts set session_hash = p_session_hash, session_expires_at = a.deadline_at + interval '10 minutes',
      ip_hash = coalesce(p_ip_hash, ip_hash), user_agent = left(coalesce(p_user_agent, user_agent), 300) where id = a.id;
    return public.portal_exam_paper(a.id) || jsonb_build_object('resumed', true);
  end if;
  if e.opens_at is not null and now() < e.opens_at then raise exception 'EXAM_NOT_OPEN'; end if;
  if e.closes_at is not null and now() >= e.closes_at then raise exception 'EXAM_CLOSED'; end if;
  deadline := now() + make_interval(mins => e.duration_minutes);
  if e.closes_at is not null and e.closes_at < deadline then deadline := e.closes_at; end if;
  select coalesce(jsonb_agg(q.id::text order by case when e.shuffle_questions then random() end, q.position, q.created_at), '[]'::jsonb) into qorder
  from public.portal_exam_questions q where q.exam_id = p_exam;
  insert into public.portal_exam_attempts(exam_id, candidate_id, session_hash, session_expires_at, deadline_at, question_order, ip_hash, user_agent, max_score)
  values (p_exam, c.id, p_session_hash, deadline + interval '10 minutes', deadline, qorder, p_ip_hash, left(p_user_agent, 300),
    (select coalesce(sum(marks), 0) from public.portal_exam_questions where exam_id = p_exam))
  returning * into a;
  return public.portal_exam_paper(a.id) || jsonb_build_object('resumed', false);
end $$;

-- Answers: {"<question id>": option index | [option indexes] | "text"}.
create or replace function public.portal_exam_clean_answers(p_attempt uuid, p_answers jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q record; v jsonb; out jsonb := '{}'::jsonb; n integer;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then return out; end if;
  for q in select qq.* from public.portal_exam_attempts a join public.portal_exam_questions qq on qq.exam_id = a.exam_id where a.id = p_attempt loop
    v := p_answers -> q.id::text; n := jsonb_array_length(q.options);
    if v is null or jsonb_typeof(v) = 'null' then continue; end if;
    if q.kind in ('single','true_false') then
      if jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^\d+$' and (v #>> '{}')::int < n then out := out || jsonb_build_object(q.id::text, v); end if;
    elsif q.kind = 'multiple' then
      if jsonb_typeof(v) = 'array' then
        out := out || jsonb_build_object(q.id::text, coalesce((select jsonb_agg(distinct x::int order by x::int) from jsonb_array_elements_text(v) x
          where x ~ '^\d+$' and x::int < n), '[]'::jsonb));
      end if;
    elsif jsonb_typeof(v) = 'string' then
      out := out || jsonb_build_object(q.id::text, left(v #>> '{}', case when q.kind = 'short' then 2000 else 30000 end));
    end if;
  end loop;
  return out;
end $$;

create or replace function public.portal_exam_save(p_session_hash text, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' or a.session_expires_at < now() then raise exception 'SESSION_ENDED'; end if;
  if now() > a.deadline_at + interval '30 seconds' then raise exception 'TIME_UP'; end if;
  update public.portal_exam_attempts set answers = public.portal_exam_clean_answers(a.id, p_answers), last_saved_at = now() where id = a.id;
  return jsonb_build_object('saved_at', now(), 'deadline_at', a.deadline_at, 'server_now', now());
end $$;

create or replace function public.portal_exam_session_upload(p_session_hash text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash;
  if not found or a.status <> 'in_progress' or a.session_expires_at < now() then raise exception 'SESSION_ENDED'; end if;
  if now() > a.deadline_at + interval '30 seconds' then raise exception 'TIME_UP'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  return jsonb_build_object('attempt_id', a.id, 'exam_id', a.exam_id, 'previous_path', a.document_path,
    'allowed_file_types', e.allowed_file_types, 'max_file_mb', e.max_file_mb);
end $$;

create or replace function public.portal_exam_set_document(p_session_hash text, p_path text, p_name text, p_size integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  if split_part(p_path, '/', 1) <> a.exam_id::text or split_part(p_path, '/', 2) <> a.id::text then raise exception 'invalid path'; end if;
  update public.portal_exam_attempts set document_path = p_path, document_name = left(p_name, 200), document_size = p_size, last_saved_at = now() where id = a.id;
  return jsonb_build_object('document_name', left(p_name, 200), 'document_size', p_size);
end $$;

create or replace function public.portal_exam_submit(p_session_hash text, p_answers jsonb, p_auto boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; late boolean;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  late := now() > a.deadline_at + interval '30 seconds';
  if not late and p_answers is not null then
    update public.portal_exam_attempts set answers = public.portal_exam_clean_answers(a.id, p_answers) where id = a.id;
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
  foreach f in array array[
    'portal_exam_candidate_exams(text,text)', 'portal_exam_paper(uuid)', 'portal_exam_start(text,text,uuid,text,text,text)',
    'portal_exam_clean_answers(uuid,jsonb)', 'portal_exam_save(text,jsonb)', 'portal_exam_session_upload(text)',
    'portal_exam_set_document(text,text,text,integer)', 'portal_exam_submit(text,jsonb,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Private storage for candidates' uploaded documents
-- ---------------------------------------------------------------------------
insert into storage.buckets(id, name, public, file_size_limit)
values ('exam-submissions', 'exam-submissions', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
drop policy if exists exam_submissions_staff_read on storage.objects;
create policy exam_submissions_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'exam-submissions' and public.portal_exam_can_read_object(name));
