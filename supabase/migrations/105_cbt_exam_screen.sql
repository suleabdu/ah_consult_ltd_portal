-- V20.16, CBT stage 1: one question at a time, answer options in a different order for each candidate, pictures in questions,
-- questions marked for review kept with the answers, and answers that arrive late because the connection dropped.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. settings ----------
alter table public.portal_exams
  add column if not exists layout text not null default 'single' constraint portal_exams_layout_check check (layout in ('single','all')),
  add column if not exists shuffle_options boolean not null default false,
  add column if not exists late_minutes integer not null default 10 constraint portal_exams_late_minutes_check check (late_minutes between 0 and 60);
-- Exams that already exist keep their options as they were set; new exams mix them unless staff choose otherwise.
alter table public.portal_exams alter column shuffle_options set default true;
comment on column public.portal_exams.late_minutes is 'How long after the finishing time answers are still accepted from a candidate whose connection dropped. They are always reported to the marker. 0 turns this off.';
alter table public.portal_exam_questions
  add column if not exists image_path text constraint portal_exam_questions_image_path_check check (image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'),
  add column if not exists image_alt text constraint portal_exam_questions_image_alt_check check (length(image_alt) <= 300),
  add column if not exists keep_order boolean not null default false;
comment on column public.portal_exam_questions.keep_order is 'true: the options are never mixed, for example when one of them is "All of the above".';
alter table public.portal_exam_attempts
  add column if not exists exam_state jsonb not null default '{}'::jsonb,
  add column if not exists last_seen_at timestamptz,
  add column if not exists late_hash text,
  add column if not exists late_sync jsonb;
create index if not exists portal_exam_attempts_late_hash_idx on public.portal_exam_attempts(late_hash) where late_hash is not null;

select pg_temp.patch('public.portal_exam_guard()', 'or new.shuffle_questions is distinct from old.shuffle_questions',
  'or new.shuffle_questions is distinct from old.shuffle_questions or new.shuffle_options is distinct from old.shuffle_options');

-- ---------- 2. the paper ----------
-- The order of the options comes from the attempt itself, so it is the same after a refresh or on another computer. Answers are
-- always stored by the original option number, so marking does not change.
create or replace function public.portal_exam_option_order(p_attempt uuid, p_question uuid, p_options jsonb)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select case when exists (select 1 from jsonb_array_elements_text(p_options) o
      where o ~* '\m(all|none|both|neither|any|either) (of )?(the )?(above|below|these|those|options?|answers?)\M' or o ~* '\m(both|only|neither) [A-H]\M' or o ~* '\m[A-H] (and|&|or) [A-H]\M' or o ~* '\m[A-H] only\M') then null
    else (select jsonb_agg(k order by md5(p_attempt::text || p_question::text || k::text)) from generate_series(0, jsonb_array_length(p_options) - 1) k) end
$$;
revoke all on function public.portal_exam_option_order(uuid, uuid, jsonb) from public, anon, authenticated;
select pg_temp.patch('public.portal_exam_paper(uuid)', '''options'', q.options,',
  '''options'', q.options, ''option_order'', case when e.shuffle_options and not q.keep_order and q.kind in (''single'',''multiple'') then public.portal_exam_option_order(a.id, q.id, q.options) end, ''image_path'', q.image_path, ''image_alt'', q.image_alt,');
select pg_temp.patch('public.portal_exam_paper(uuid)', '''retake_mode'', e.retake_mode)', '''retake_mode'', e.retake_mode, ''layout'', e.layout, ''late_minutes'', e.late_minutes)');
select pg_temp.patch('public.portal_exam_paper(uuid)', '''attempt_no'', a.attempt_no,', '''attempt_no'', a.attempt_no, ''state'', a.exam_state,');

select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', 'e.proctoring_enabled, e.require_camera, e.max_warnings,', 'e.proctoring_enabled, e.require_camera, e.max_warnings, e.layout, e.late_minutes,');

-- ---------- 3. saving: answers, questions marked for review, and "still here" ----------
drop function public.portal_exam_save(text, jsonb, bigint);
create function public.portal_exam_save(p_session_hash text, p_answers jsonb, p_seq bigint default null, p_state jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; st jsonb;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' or a.session_expires_at < now() then raise exception 'SESSION_ENDED'; end if;
  if now() > a.deadline_at + interval '30 seconds' then raise exception 'TIME_UP'; end if;
  -- Only question numbers of this paper are kept: marked for review, opened, and the one on screen.
  if jsonb_typeof(p_state) = 'object' then
    st := jsonb_build_object(
      'review', (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements_text(case when jsonb_typeof(p_state->'review') = 'array' then p_state->'review' else '[]' end) x where a.question_order ? x),
      'seen', (select coalesce(jsonb_agg(distinct x), '[]') from jsonb_array_elements_text(case when jsonb_typeof(p_state->'seen') = 'array' then p_state->'seen' else '[]' end) x where a.question_order ? x),
      'at', case when a.question_order ? (p_state->>'at') then p_state->>'at' end);
  end if;
  if p_seq is not null and p_seq <= a.answers_seq then
    -- Already have this save or a newer one: acknowledge without overwriting.
    update public.portal_exam_attempts set last_seen_at = now() where id = a.id;
    return jsonb_build_object('saved_at', coalesce(a.last_saved_at, now()), 'deadline_at', a.deadline_at, 'server_now', now(), 'stale', true);
  end if;
  update public.portal_exam_attempts
     set answers = public.portal_exam_clean_answers(a.id, p_answers), last_saved_at = now(), last_seen_at = now(),
         answers_seq = coalesce(p_seq, a.answers_seq), exam_state = coalesce(st, a.exam_state)
   where id = a.id;
  return jsonb_build_object('saved_at', now(), 'deadline_at', a.deadline_at, 'server_now', now());
end $$;
revoke all on function public.portal_exam_save(text, jsonb, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.portal_exam_save(text, jsonb, bigint, jsonb) to service_role;

-- ---------- 4. answers that arrive late because the connection dropped ----------
-- The page locks at the finishing time and keeps trying to send. What arrives within late_minutes is accepted and recorded for the
-- marker: when it came, how many answers it changed, and the answers as they were before.
create function public.portal_exam_apply_late(p_attempt uuid, p_answers jsonb, p_seq bigint)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; m integer; clean jsonb; n integer;
begin
  select * into a from public.portal_exam_attempts where id = p_attempt for update;
  select late_minutes into m from public.portal_exams where id = a.exam_id;
  if jsonb_typeof(p_answers) is distinct from 'object' or m = 0 or now() > a.deadline_at + make_interval(mins => m) or a.late_sync is not null
     or coalesce(p_seq, 0) <= a.answers_seq then return false; end if;
  clean := public.portal_exam_clean_answers(a.id, p_answers);
  select count(*) into n from jsonb_array_elements_text(a.question_order) q where clean->q is distinct from a.answers->q;
  if n = 0 then return false; end if;
  update public.portal_exam_attempts set answers = clean, answers_seq = p_seq, last_saved_at = now(),
    late_sync = jsonb_build_object('at', now(), 'seconds', greatest(0, round(extract(epoch from now() - a.deadline_at))), 'changed', n, 'before', a.answers) where id = a.id;
  return true;
end $$;
revoke all on function public.portal_exam_apply_late(uuid, jsonb, bigint) from public, anon, authenticated;

create function public.portal_exam_late(p_session_hash text, p_answers jsonb, p_seq bigint)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; kept boolean := false;
begin
  select * into a from public.portal_exam_attempts where late_hash = p_session_hash for update;
  if not found then raise exception 'SESSION_ENDED'; end if;
  -- Only an attempt the clock ended, before anyone marked it, published its results or started another attempt.
  if a.status = 'submitted' and a.auto_submitted and a.graded_at is null and a.manual_scores = '{}'::jsonb and a.integrity_decision is null
     and not exists (select 1 from public.portal_exam_attempts x where x.candidate_id = a.candidate_id and x.attempt_no > a.attempt_no)
     and exists (select 1 from public.portal_exams e where e.id = a.exam_id and e.results_published_at is null) then
    kept := public.portal_exam_apply_late(a.id, p_answers, p_seq);
    if kept then perform public.portal_exam_recompute(a.id); end if;
  end if;
  return jsonb_build_object('submitted_at', a.submitted_at, 'auto_submitted', a.auto_submitted, 'late_kept', kept);
end $$;
revoke all on function public.portal_exam_late(text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.portal_exam_late(text, jsonb, bigint) to service_role;

select pg_temp.patch('public.portal_exam_close_expired(uuid)', 'session_hash = null, session_expires_at = null', 'late_hash = session_hash, session_hash = null, session_expires_at = null');
drop function public.portal_exam_submit(text, jsonb, boolean);
create function public.portal_exam_submit(p_session_hash text, p_answers jsonb, p_auto boolean, p_seq bigint default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; late boolean; unanswered integer;
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  late := now() > a.deadline_at + interval '30 seconds';
  if not late and p_answers is not null then
    update public.portal_exam_attempts set answers = public.portal_exam_clean_answers(a.id, p_answers) where id = a.id;
  elsif late and p_answers is not null then
    perform public.portal_exam_apply_late(a.id, p_answers, coalesce(p_seq, a.answers_seq + 1));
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
    'score', null, 'max_score', null, 'late_kept', a.late_sync is not null,
    'needs_marking', a.needs_marking);
end $$;
revoke all on function public.portal_exam_submit(text, jsonb, boolean, bigint) from public, anon, authenticated;
grant execute on function public.portal_exam_submit(text, jsonb, boolean, bigint) to service_role;
-- The secret that late answers are matched with is of no use once they are no longer accepted.
create or replace function public.portal_exam_late_clear() returns void language sql security definer set search_path = public, pg_temp as $$
  update public.portal_exam_attempts set late_hash = null where late_hash is not null and deadline_at < now() - interval '1 hour' $$;
revoke all on function public.portal_exam_late_clear() from public, anon, authenticated;
do $$ begin perform cron.schedule('exam-late-clear', '23 * * * *', 'select public.portal_exam_late_clear()'); exception when others then raise notice 'pg_cron is not available'; end $$;

-- ---------- 5. pictures in questions ----------
-- Private: staff who manage the exam see them; candidates get a short-lived link with their paper.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('exam-question-images', 'exam-question-images', false, 3145728, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create function public.portal_exam_image_access(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare part text := split_part(coalesce(p_name, ''), '/', 1); st text;
begin
  if part !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not public.portal_exam_can_manage(part::uuid) then return false; end if;
  if not p_write then return true; end if;
  select status into st from public.portal_exams where id = part::uuid;
  return st = 'draft' or public.is_admin();
end $$;
revoke all on function public.portal_exam_image_access(text, boolean) from public, anon;
grant execute on function public.portal_exam_image_access(text, boolean) to authenticated, service_role;
drop policy if exists exam_question_images_read on storage.objects;
create policy exam_question_images_read on storage.objects for select to authenticated using (bucket_id = 'exam-question-images' and public.portal_exam_image_access(name, false));
drop policy if exists exam_question_images_insert on storage.objects;
create policy exam_question_images_insert on storage.objects for insert to authenticated with check (bucket_id = 'exam-question-images' and public.portal_exam_image_access(name, true));
drop policy if exists exam_question_images_delete on storage.objects;
create policy exam_question_images_delete on storage.objects for delete to authenticated using (bucket_id = 'exam-question-images' and public.portal_exam_image_access(name, true)
  and not exists (select 1 from public.portal_exam_questions q where q.image_path = name));
