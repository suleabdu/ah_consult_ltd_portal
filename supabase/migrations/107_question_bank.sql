-- V20.18, CBT stage 3: a question bank for each course, and a random set of questions for each candidate.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. the bank ----------
create function public.portal_bank_can(p_course text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and p_course is not null and (public.portal_exam_coordinator() or public.portal_exam_course_tutor(p_course)) $$;
revoke all on function public.portal_bank_can(text) from public, anon; grant execute on function public.portal_bank_can(text) to authenticated, service_role;

create table public.portal_question_bank (
  id uuid primary key default gen_random_uuid(),
  course_code text not null references public.courses(code) on update cascade on delete cascade,
  topic text constraint portal_question_bank_topic_check check (length(topic) between 1 and 80),
  difficulty text constraint portal_question_bank_difficulty_check check (difficulty in ('easy','medium','hard')),
  kind text not null constraint portal_question_bank_kind_check check (kind in ('single','multiple','true_false','short','essay')),
  prompt text not null constraint portal_question_bank_prompt_check check (length(trim(prompt)) between 1 and 5000),
  options jsonb not null default '[]', correct jsonb,
  marks numeric(8,2) not null default 1 constraint portal_question_bank_marks_check check (marks > 0 and marks <= 1000),
  keep_order boolean not null default false,
  image_path text, image_alt text constraint portal_question_bank_alt_check check (length(image_alt) <= 300),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  -- The same question is kept once for each course.
  fingerprint text generated always as (md5(kind || chr(10) || lower(trim(prompt)) || chr(10) || options::text)) stored,
  constraint portal_question_bank_once unique (course_code, fingerprint),
  constraint portal_question_bank_image_check check (image_path is null or image_path like 'bank/%')
);
create index portal_question_bank_created_by_idx on public.portal_question_bank(created_by);
comment on table public.portal_question_bank is 'Questions kept for reuse, by course, topic and difficulty. Exams get their own copy, so changing the bank never changes an exam.';
alter table public.portal_question_bank enable row level security;
revoke all on public.portal_question_bank from public, anon, authenticated;
grant select, insert, update, delete on public.portal_question_bank to authenticated; grant all on public.portal_question_bank to service_role;
create policy portal_question_bank_all on public.portal_question_bank for all to authenticated using (public.portal_bank_can(course_code)) with check (public.portal_bank_can(course_code));

-- The bank checks options and answers by the same rules as an exam question.
do $$
declare d text := replace(pg_get_functiondef('public.portal_exam_questions_guard()'::regprocedure), chr(13), ''); a int; b int;
begin
  d := replace(d, 'public.portal_exam_questions_guard()', 'public.portal_question_bank_guard()');
  d := replace(d, 'target uuid := coalesce(new.exam_id, old.exam_id); ', '');
  a := position('  if exists (select 1 from public.portal_exam_attempts' in d); b := position('  if tg_op = ''DELETE'' then return old; end if;' in d);
  if a = 0 or b <= a then raise exception 'question rules not found'; end if;
  d := left(d, a - 1) || '  new.updated_at := now(); new.topic := nullif(regexp_replace(trim(new.topic), ''\s+'', '' '', ''g''), ''''); if tg_op = ''UPDATE'' then new.created_by := old.created_by; new.created_at := old.created_at; end if;' || chr(10) || substr(d, b);
  execute d;
end $$;
revoke all on function public.portal_question_bank_guard() from public, anon, authenticated;
create trigger portal_question_bank_guard before insert or update on public.portal_question_bank for each row execute function public.portal_question_bank_guard();

-- Pictures of bank questions: bank/<course>/<file>.
select pg_temp.patch('public.portal_exam_image_access(text,boolean)', E'begin\n', E'begin\n  if part = ''bank'' then return public.portal_bank_can(split_part(p_name, ''/'', 2)); end if;\n');

-- ---------- 2. topics on exam questions, and the random set ----------
alter table public.portal_exam_questions
  add column topic text constraint portal_exam_questions_topic_check check (length(topic) between 1 and 80),
  add column difficulty text constraint portal_exam_questions_difficulty_check check (difficulty in ('easy','medium','hard')),
  add column bank_id uuid references public.portal_question_bank(id) on delete set null;
create index portal_exam_questions_bank_idx on public.portal_exam_questions(bank_id);
-- Removing a bank question clears the link even on an exam that has started; nothing else about that exam changes.
select pg_temp.patch('public.portal_exam_questions_guard()', E'begin\n  if exists', E'begin\n  if tg_op = ''UPDATE'' and new.bank_id is null and (to_jsonb(new) - ''bank_id'') = (to_jsonb(old) - ''bank_id'') then return new; end if;\n  if exists');

create function public.portal_exam_draw_valid(p_draw jsonb) returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_draw is null or (jsonb_typeof(p_draw) = 'array' and jsonb_array_length(p_draw) between 1 and 30 and not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_draw) = 'array' then p_draw else '[]' end) r where jsonb_typeof(r) <> 'object'
      or coalesce(r->>'count', '') !~ '^[1-9][0-9]{0,2}$' or coalesce(r->>'difficulty', 'easy') not in ('easy','medium','hard') or length(coalesce(r->>'topic', 'x')) not between 1 and 80)) $$;
alter table public.portal_exams add column draw jsonb,
  add constraint portal_exams_draw_check check (public.portal_exam_draw_valid(draw)),
  add constraint portal_exams_draw_online_check check (draw is null or exam_mode = 'online');
comment on column public.portal_exams.draw is 'Random set: [{topic, difficulty, count}]. A question belongs to the first line it fits; questions that fit no line go to everyone. Empty = every question for everyone.';

create function public.portal_exam_draw_map(p_exam uuid) returns table(question_id uuid, marks numeric, line integer) language sql stable security definer set search_path = public, pg_temp as $$
  select q.id, q.marks, (select min(r.n)::int from jsonb_array_elements(e.draw) with ordinality r(x, n)
    where (r.x->>'topic' is null or lower(r.x->>'topic') = lower(coalesce(q.topic, ''))) and (r.x->>'difficulty' is null or r.x->>'difficulty' = q.difficulty))
  from public.portal_exams e join public.portal_exam_questions q on q.exam_id = e.id where e.id = p_exam $$;
-- What is wrong with the random set, or null. Every candidate must get the same number of questions and the same marks.
create function public.portal_exam_draw_problem(p_exam uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case when p.n < (r.x->>'count')::int then format('Random questions, line %s: %s asked for but only %s fit.', r.n, r.x->>'count', p.n)
              when p.kinds > 1 then format('Random questions, line %s: every question must carry the same marks, so the exam is equal for all candidates.', r.n) end
  from public.portal_exams e, jsonb_array_elements(e.draw) with ordinality r(x, n),
    lateral (select count(*) n, count(distinct m.marks) kinds from public.portal_exam_draw_map(p_exam) m where m.line = r.n) p
  where e.id = p_exam and (p.n < (r.x->>'count')::int or p.kinds > 1) order by r.n limit 1 $$;
create function public.portal_exam_pick(p_exam uuid) returns setof uuid language sql volatile security definer set search_path = public, pg_temp as $$
  select question_id from (select m.question_id, m.line, row_number() over (partition by m.line order by random()) k from public.portal_exam_draw_map(p_exam) m) z
  where line is null or k <= (select (e.draw->(z.line - 1)->>'count')::int from public.portal_exams e where e.id = p_exam) $$;
create function public.portal_exam_question_count(p_exam uuid) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select (count(*) filter (where line is null))::int + coalesce((select sum((r->>'count')::int)::int from public.portal_exams e, jsonb_array_elements(e.draw) r where e.id = p_exam), 0) from public.portal_exam_draw_map(p_exam) $$;
-- The questions of one attempt when they were drawn; null = every question of the exam.
create function public.portal_exam_drawn(p_attempt uuid) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when e.draw is not null and a.mode = 'online' then a.question_order end from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id where a.id = p_attempt $$;
revoke all on function public.portal_exam_draw_map(uuid), public.portal_exam_draw_problem(uuid), public.portal_exam_pick(uuid), public.portal_exam_question_count(uuid), public.portal_exam_drawn(uuid) from public, anon, authenticated;

create or replace function public.portal_exam_max(p_exam uuid) returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select case when e.draw is null then coalesce((select sum(marks) from public.portal_exam_questions where exam_id = p_exam), e.paper_total)
    else (select coalesce(sum(m.marks) filter (where m.line is null), 0) from public.portal_exam_draw_map(p_exam) m)
      + coalesce((select sum((r.x->>'count')::int * (select max(m.marks) from public.portal_exam_draw_map(p_exam) m where m.line = r.n)) from jsonb_array_elements(e.draw) with ordinality r(x, n)), 0) end
  from public.portal_exams e where e.id = p_exam $$;

-- Locked once candidates start; a published exam can only move from one complete set to another.
create function public.portal_exam_draw_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare problem text;
begin
  if tg_table_name = 'portal_exams' then
    if new.draw is not distinct from old.draw then return null; end if;
    if exists (select 1 from public.portal_exam_attempts where exam_id = new.id) then raise exception 'The random questions cannot change after candidates have started this exam.'; end if;
    if new.status = 'published' then problem := public.portal_exam_draw_problem(new.id); end if;
  elsif exists (select 1 from public.portal_exams where id = coalesce(new.exam_id, old.exam_id) and status = 'published' and draw is not null) then
    problem := public.portal_exam_draw_problem(coalesce(new.exam_id, old.exam_id));
  end if;
  if problem is not null then raise exception '%', problem; end if; return null;
end $$;
revoke all on function public.portal_exam_draw_guard() from public, anon, authenticated;
create trigger portal_exams_draw after update of draw on public.portal_exams for each row execute function public.portal_exam_draw_guard();
create trigger portal_exam_questions_draw after insert or update or delete on public.portal_exam_questions for each row execute function public.portal_exam_draw_guard();

-- ---------- 3. publishing, starting, marking ----------
select pg_temp.patch('public.portal_exam_set_status(uuid,text)', E'before publishing.'';\n    end if;\n  end if;', E'before publishing.'';\n    end if;\n    if public.portal_exam_draw_problem(p_exam) is not null then raise exception ''%'', public.portal_exam_draw_problem(p_exam); end if;\n  end if;');
do $$ declare f text := 'public.portal_exam_start(text,text,uuid,text,text,text,text,text)'; begin
  perform pg_temp.patch(f, 'from public.portal_exam_questions q where q.exam_id = p_exam;', 'from public.portal_exam_questions q where q.exam_id = p_exam and (e.draw is null or q.id in (select public.portal_exam_pick(p_exam)));');
  perform pg_temp.patch(f, '(select coalesce(sum(marks), 0) from public.portal_exam_questions where exam_id = p_exam))', 'coalesce(public.portal_exam_max(p_exam), 0))');
  -- Going on from the previous attempt means the same questions; a fresh retake draws again.
  perform pg_temp.patch(f, '      update public.portal_exam_attempts set answers = public.portal_exam_clean_answers', E'      if e.draw is not null then update public.portal_exam_attempts set question_order = prev.question_order where id = a.id; end if;\n      update public.portal_exam_attempts set answers = public.portal_exam_clean_answers');
end $$;
do $$ declare d text := replace(pg_get_functiondef('public.portal_exam_autoscore(uuid,jsonb)'::regprocedure), chr(13), ''); begin
  if position('p_answers jsonb)' in d) = 0 or position('where exam_id = p_exam order by' in d) = 0 then raise exception 'portal_exam_autoscore has changed'; end if;
  d := replace(replace(d, 'p_answers jsonb)', 'p_answers jsonb, p_only jsonb default null)'), 'where exam_id = p_exam order by', 'where exam_id = p_exam and (p_only is null or p_only ? id::text) order by');
  drop function public.portal_exam_autoscore(uuid, jsonb); execute d;
end $$;
revoke all on function public.portal_exam_autoscore(uuid, jsonb, jsonb) from public, anon, authenticated;
select pg_temp.patch('public.portal_exam_recompute(uuid)', 'public.portal_exam_autoscore(a.exam_id, a.answers)', 'public.portal_exam_autoscore(a.exam_id, a.answers, public.portal_exam_drawn(a.id))');
select pg_temp.patch('public.portal_exam_recompute(uuid)', 'where exam_id = a.exam_id loop', 'where exam_id = a.exam_id and (public.portal_exam_drawn(a.id) is null or public.portal_exam_drawn(a.id) ? id::text) loop');
select pg_temp.patch('public.portal_exam_clean_answers(uuid,jsonb)', 'where a.id = p_attempt loop', 'where a.id = p_attempt and (public.portal_exam_drawn(a.id) is null or a.question_order ? qq.id::text) loop');
select pg_temp.patch('public.portal_exam_submit(text,jsonb,boolean,bigint)', 'where q.exam_id = a.exam_id and (e.all_required or q.required)', 'where q.exam_id = a.exam_id and (e.all_required or q.required) and (e.draw is null or a.question_order ? q.id::text)');
select pg_temp.patch('public.portal_exam_grade(uuid,jsonb,text)', 'where id::text = k and exam_id = a.exam_id;', 'where id::text = k and exam_id = a.exam_id and (public.portal_exam_drawn(a.id) is null or a.question_order ? k);');
select pg_temp.patch('public.portal_exam_results(text,text)', 'where q.exam_id = e.id group by q.kind', 'where q.exam_id = e.id and (public.portal_exam_drawn(a.id) is null or a.question_order ? q.id::text) group by q.kind');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', '(select count(*) from public.portal_exam_questions q where q.exam_id = e.id) question_count', 'public.portal_exam_question_count(e.id) question_count');
-- On paper the office records one total: the questions differ from candidate to candidate.
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', '    if msg is null and per_q then', E'    if msg is null and per_q and e.draw is not null then msg := ''Enter one total mark. This exam gives each candidate different questions.''; end if;\n    if msg is null and per_q then');
