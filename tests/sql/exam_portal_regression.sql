-- Exam Portal (results, supervision), document designs, AI suggestion settings and
-- appearance preferences (migrations 073-077).
-- Runs on a database where every migration has been applied (scripts/test-sql.sh).
-- Everything happens inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
\ir as_student.sql
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000000e1','tutor1@example.test'),
  ('00000000-0000-0000-0000-0000000000e2','tutor2@example.test'),
  ('00000000-0000-0000-0000-0000000000e3','coord@example.test'),
  ('00000000-0000-0000-0000-0000000000e4','admin@example.test');
insert into public.staff(id, full_name, email, role, status) values
  ('00000000-0000-0000-0000-0000000000e1','Tutor One','tutor1@example.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000000e2','Tutor Two','tutor2@example.test','tutor','approved'),
  ('00000000-0000-0000-0000-0000000000e3','Coordinator','coord@example.test','academic','approved'),
  ('00000000-0000-0000-0000-0000000000e4','Admin','admin@example.test','administrator','approved');

insert into public.intakes(label, year, month) select 'Exam Test Intake', extract(year from now())::int, extract(month from now())::int;
-- Supervision counts at most one warning per 10 seconds (migration 082); tests age the log.
create function pg_temp.age_events(h text) returns void language sql as $$
  update public.portal_exam_attempts set proctor_events = (select coalesce(jsonb_agg(jsonb_set(x, '{at}', to_jsonb(((x->>'at')::timestamptz - interval '1 minute')))), '[]'::jsonb) from jsonb_array_elements(proctor_events) x)
  where session_hash = h $$;
create temp table r(name text, ok boolean);
grant all on r to authenticated, anon;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, anon;

-- ---------- tutor builds an exam ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
with e as (insert into public.portal_exams(title, duration_minutes, status, document_required) values ('Site Safety Test', 30, 'published', false) returning id, status, created_by_name)
insert into ids select 'exam', id from e;
insert into r select 'new exams always start as draft', status = 'draft' from public.portal_exams where id = (select v from ids where k='exam');
insert into r select 'creator name is recorded', created_by_name = 'Tutor One' from public.portal_exams where id = (select v from ids where k='exam');
with q as (insert into public.portal_exam_questions(exam_id, position, kind, prompt, options, correct, marks)
  values ((select v from ids where k='exam'), 1, 'single', 'Which colour is a safety helmet for visitors?', '["White","Black","Red"]', '[0]', 2) returning id)
insert into ids select 'q1', id from q;
with q as (insert into public.portal_exam_questions(exam_id, position, kind, prompt, correct, marks)
  values ((select v from ids where k='exam'), 2, 'short', 'What does PPE stand for?', '["Personal Protective Equipment"]', 3) returning id)
insert into ids select 'q2', id from q;
with q as (insert into public.portal_exam_questions(exam_id, position, kind, prompt, marks)
  values ((select v from ids where k='exam'), 3, 'essay', 'Describe a toolbox talk.', 5) returning id)
insert into ids select 'q3', id from q;
do $$ begin
  begin perform public.portal_exam_set_status((select v from ids where k='exam'), 'published'); insert into r values ('cannot publish without candidates', false);
  exception when others then insert into r values ('cannot publish without candidates', sqlerrm like '%candidate%'); end;
end $$;
select pg_temp.enrol((select v from ids where k='exam'), 'ada@example.test', 'AHS-001') \g /dev/null
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), '  Ada   Obi ', ' Ada@Example.TEST ', 'AHS-001');
insert into r select 'candidate email and name are normalised', email = 'ada@example.test' and full_name = 'Ada Obi' from public.portal_exam_candidates where exam_id = (select v from ids where k='exam');
select public.portal_exam_set_status((select v from ids where k='exam'), 'published');
insert into r select 'tutor can publish a complete exam', status = 'published' and published_at is not null from public.portal_exams where id = (select v from ids where k='exam');

-- ---------- another tutor cannot see or change it ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
insert into r select 'other tutors cannot see the exam', count(*) = 0 from public.portal_exams where id = (select v from ids where k='exam');
insert into r select 'other tutors cannot see answer keys', count(*) = 0 from public.portal_exam_questions where exam_id = (select v from ids where k='exam');
-- ---------- coordinator can ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e3',true);
insert into r select 'coordinator sees every exam', count(*) = 1 from public.portal_exams where id = (select v from ids where k='exam');
-- ---------- signed-out visitors and candidate functions ----------
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r values ('anon cannot read exams', not has_table_privilege('anon','public.portal_exams','select'));
insert into r values ('anon cannot read questions', not has_table_privilege('anon','public.portal_exam_questions','select'));
insert into r values ('candidate functions are service-role only',
  not has_function_privilege('anon','public.portal_exam_start(text,text,uuid,text,text,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.portal_exam_start(text,text,uuid,text,text,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.portal_exam_submit(text,jsonb,boolean,bigint)','execute'));

-- ---------- candidate sits the exam (as the Edge Function would) ----------
insert into r select 'wrong ID is rejected', public.portal_exam_candidate_exams('ada@example.test','WRONG') is null;
insert into r select 'email and ID sign in (case-insensitive)', (public.portal_exam_candidate_exams('ADA@example.test','ahs-001')->>'name') = 'Ada Obi';
insert into r select 'exam list hides answer keys', public.portal_exam_candidate_exams('ada@example.test','AHS-001')::text not like '%Personal Protective%';
do $$ declare p jsonb; begin
  p := public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('a',64), 'iphash', 'test-agent');
  insert into r values ('paper has every question', jsonb_array_length(p->'questions') = 3);
  insert into r values ('paper never includes correct answers', p::text not like '%correct%' and p::text not like '%Personal Protective%');
  insert into r values ('deadline follows the time allowed', (p->>'deadline_at')::timestamptz between now() + interval '29 minutes' and now() + interval '31 minutes');
  p := public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('b',64), 'iphash', 'test-agent');
  insert into r values ('signing in again resumes the same attempt', (p->>'resumed')::boolean and (select count(*) from public.portal_exam_attempts) = 1);
end $$;
do $$ begin
  begin perform public.portal_exam_save(repeat('a',64), '{}'::jsonb); insert into r values ('old session stops working after resume', false);
  exception when others then insert into r values ('old session stops working after resume', sqlerrm like '%SESSION_ENDED%'); end;
end $$;
select public.portal_exam_save(repeat('b',64), jsonb_build_object(
  (select v from ids where k='q1')::text, 0,
  (select v from ids where k='q2')::text, '  personal  protective equipment ',
  (select v from ids where k='q3')::text, 'A short safety briefing before work starts.',
  'not-a-question', 'ignored'));
insert into r select 'unknown answer keys are dropped', not (answers ? 'not-a-question') from public.portal_exam_attempts;
do $$ begin
  begin update public.portal_exam_questions set marks = 10 where id = (select v from ids where k='q1'); insert into r values ('questions lock once an attempt exists', false);
  exception when others then insert into r values ('questions lock once an attempt exists', sqlerrm like '%locked%'); end;
end $$;
do $$ declare s jsonb; begin
  s := public.portal_exam_submit(repeat('b',64), null, false);
  insert into r values ('submission returns needs_marking for essays', (s->>'needs_marking')::boolean);
end $$;
insert into r select 'objective questions are auto-marked', auto_score = 5 and max_score = 10 and status = 'submitted' and session_hash is null from public.portal_exam_attempts;
do $$ begin
  begin perform public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('c',64), null, null); insert into r values ('cannot sit twice', false);
  exception when others then insert into r values ('cannot sit twice', sqlerrm like '%ALREADY_SUBMITTED%'); end;
end $$;

-- ---------- grading ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
do $$ begin
  begin perform public.portal_exam_grade((select id from public.portal_exam_attempts limit 1), '{}'::jsonb, null); insert into r values ('other tutors cannot grade', false);
  exception when others then insert into r values ('other tutors cannot grade', true); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
do $$ begin
  begin perform public.portal_exam_grade((select id from public.portal_exam_attempts limit 1), jsonb_build_object((select v from ids where k='q3')::text, 9), null); insert into r values ('marks cannot exceed the question', false);
  exception when others then insert into r values ('marks cannot exceed the question', sqlerrm like '%between 0%'); end;
end $$;
select public.portal_exam_grade((select id from public.portal_exam_attempts limit 1), jsonb_build_object((select v from ids where k='q3')::text, 4), 'Good answer.');
insert into r select 'final score combines automatic and manual marks', final_score = 9 and status = 'graded' and not needs_marking and graded_by_name = 'Tutor One' from public.portal_exam_attempts;
do $$ begin
  begin delete from public.portal_exams where id = (select v from ids where k='exam');
    insert into r select 'exams with attempts cannot be deleted', exists (select 1 from public.portal_exams where id = (select v from ids where k='exam'));
  exception when others then insert into r values ('exams with attempts cannot be deleted', true); end;
end $$;
-- ---------- results are published deliberately (migration 077) ----------
update public.portal_exams set results_published_at = now() where id = (select v from ids where k='exam');
insert into r select 'results cannot be published by a direct update', results_published_at is null from public.portal_exams where id = (select v from ids where k='exam');
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'marked results stay hidden until published', x->>'graded_score' is null and x->>'feedback' is null
  from jsonb_array_elements(public.portal_exam_candidate_exams('ada@example.test','AHS-001')->'exams') x;
insert into r select 'result check shows being marked before publishing', x->>'state' = 'being_marked' and jsonb_typeof(x->'result') = 'null'
  from jsonb_array_elements(public.portal_exam_results('ada@example.test','AHS-001')->'exams') x;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
do $$ begin
  begin perform public.portal_exam_publish_results((select v from ids where k='exam'), true); insert into r values ('other tutors cannot publish results', false);
  exception when others then insert into r values ('other tutors cannot publish results', sqlerrm like '%not yours%'); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
select public.portal_exam_publish_results((select v from ids where k='exam'), true);
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'publishing is audit logged', exists (select 1 from public.audit_log where action = 'portal_exam_results_published');
-- V20.14: a finished exam shows as marked. No score leaves the Exam Portal, and the slip opens with the full result.
insert into r select 'candidate sees the exam is marked, without a score', x->>'graded_score' is null and x->>'graded_max' is null and x->>'feedback' is null and (x->>'result_ready')::boolean and not (x->>'full_result_ready')::boolean and x::text not like '%Good answer%'
  from jsonb_array_elements(public.portal_exam_candidate_exams('ada@example.test','AHS-001')->'exams') x;
insert into r select 'the slip stays closed until the full result is complete', x->>'state' = 'marked' and jsonb_typeof(x->'result') = 'null'
  from jsonb_array_elements(public.portal_exam_results('ada@example.test','AHS-001')->'exams') x;
insert into r select 'result slip never includes answers or keys', public.portal_exam_results('ada@example.test','AHS-001')::text not like '%Personal Protective%'
  and public.portal_exam_results('ada@example.test','AHS-001')::text not like '%"answers"%';
insert into r select 'wrong ID cannot check results', public.portal_exam_results('ada@example.test','WRONG') is null;
insert into r values ('result and supervision functions are service-role only',
  not has_function_privilege('anon','public.portal_exam_results(text,text)','execute') and not has_function_privilege('authenticated','public.portal_exam_results(text,text)','execute')
  and not has_function_privilege('anon','public.portal_exam_proctor(text,text,jsonb,text)','execute') and not has_function_privilege('authenticated','public.portal_exam_proctor(text,text,jsonb,text)','execute'));

-- ---------- supervision: warnings, then automatic submission ----------
-- This exam is set to submit after the warning limit (migration 082 makes "flag only" the default).
update public.portal_exams set warning_action = 'submit' where id = (select v from ids where k='exam');
select pg_temp.enrol((select v from ids where k='exam'), 'ben@example.test', 'AHS-002') \g /dev/null
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='exam'), 'Ben Ude', 'ben@example.test', 'AHS-002');
do $$ declare p jsonb; w jsonb; begin
  p := public.portal_exam_start('ben@example.test','AHS-002',(select v from ids where k='exam'), repeat('d',64), null, null);
  insert into r values ('paper carries the supervision rules', (p#>>'{exam,proctoring_enabled}')::boolean and (p#>>'{exam,max_warnings}')::int = 2);
  perform public.portal_exam_proctor(repeat('d',64), 'device_check', '{"camera":true,"noise_db":-52}');
  -- Saves are ordered: a late, older save never replaces newer answers (migration 078).
  perform public.portal_exam_save(repeat('d',64), jsonb_build_object((select v from ids where k='q2')::text, 'newer'), 200);
  w := public.portal_exam_save(repeat('d',64), jsonb_build_object((select v from ids where k='q2')::text, 'older'), 100);
  insert into r select 'late older saves are ignored', (w->>'stale')::boolean and a.answers->>(select v from ids where k='q2')::text = 'newer'
    from public.portal_exam_attempts a where a.session_hash = repeat('d',64);
  w := public.portal_exam_proctor(repeat('d',64), 'tab_hidden', '{}', 'evt-0000001');
  insert into r values ('first incident is a warning', (w->>'warnings')::int = 1 and not (w->>'submitted')::boolean);
  w := public.portal_exam_proctor(repeat('d',64), 'tab_hidden', '{}', 'evt-0000001');
  insert into r values ('a retried supervision event is counted once', (w->>'warnings')::int = 1 and (w->>'duplicate')::boolean);
  begin perform public.portal_exam_proctor(repeat('d',64), 'tab_hidden', '{}', 'bad id!'); insert into r values ('malformed event ids are rejected', false);
  exception when others then insert into r values ('malformed event ids are rejected', true); end;
  begin perform public.portal_exam_proctor(repeat('d',64), 'nonsense', '{}'); insert into r values ('unknown supervision events are rejected', false);
  exception when others then insert into r values ('unknown supervision events are rejected', true); end;
  w := public.portal_exam_proctor(repeat('d',64), 'window_blur', '{}');
  insert into r values ('a second incident within 10 seconds is not counted', (w->>'warnings')::int = 1 and not (w->>'counted')::boolean);
  w := public.portal_exam_proctor(repeat('d',64), 'talking', '{}');
  insert into r values ('talking and noise are logged but never counted', (w->>'warnings')::int = 1 and not (w->>'counted')::boolean);
  perform pg_temp.age_events(repeat('d',64));
  w := public.portal_exam_proctor(repeat('d',64), 'looking_away', '{}');
  insert into r values ('second incident is the final warning', (w->>'warnings')::int = 2 and not (w->>'submitted')::boolean);
  perform pg_temp.age_events(repeat('d',64));
  w := public.portal_exam_proctor(repeat('d',64), 'multiple_faces', '{}');
  insert into r values ('more than two warnings submits the exam', (w->>'submitted')::boolean);
end $$;
insert into r select 'automatic submission is recorded with its reason and log',
  a.status = 'submitted' and a.auto_submitted and a.auto_submit_reason like 'Submitted automatically after 3%' and jsonb_array_length(a.proctor_events) = 5 and (a.device_check->>'noise_db')::int = -52
  from public.portal_exam_attempts a join public.portal_exam_candidates c on c.id = a.candidate_id where c.email = 'ben@example.test';

-- ---------- retakes, flag-only warnings and time-up submission (migration 082) ----------
update public.portal_exams set retakes_allowed = 1, warning_action = 'flag' where id = (select v from ids where k='exam');
-- Ada submitted attempt 1 herself: no retake, and staff cannot grant one.
do $$ declare x jsonb; begin
  x := public.portal_exam_candidate_exams('ada@example.test','AHS-001');
  insert into r values ('a candidate who submitted themselves cannot retake', not (x#>>'{exams,0,can_retake}')::boolean);
  begin perform public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('e',64), null, null);
    insert into r values ('starting a retake after a self-submission is refused', false);
  exception when others then insert into r values ('starting a retake after a self-submission is refused', sqlerrm like '%EXAM_ALREADY_SUBMITTED%'); end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
do $$ begin perform public.portal_exam_grant_retake((select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')), 1);
  insert into r values ('a tutor cannot grant a retake after a self-submission', false);
exception when others then insert into r values ('a tutor cannot grant a retake after a self-submission', sqlerrm like '%Only an administrator%'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true);
do $$ begin perform public.portal_exam_grant_retake((select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')), 1, '');
  insert into r values ('an administrator override needs a reason', false);
exception when others then insert into r values ('an administrator override needs a reason', sqlerrm like '%Give a reason%'); end $$;
select public.portal_exam_grant_retake((select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')), 1, 'Submitted by mistake, confirmed by email');
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
do $$ declare x jsonb; begin
  x := public.portal_exam_candidate_exams('ada@example.test','AHS-001');
  insert into r values ('an administrator can grant a retake after a self-submission, with the reason recorded', (x#>>'{exams,0,can_retake}')::boolean
    and exists (select 1 from public.portal_exam_candidates where email = 'ada@example.test' and retake_override_reason = 'Submitted by mistake, confirmed by email' and retake_override_by_name = 'Admin')
    and exists (select 1 from public.audit_log where action = 'portal_exam_retake_override'));
end $$;
update public.portal_exam_candidates set extra_attempts = 0, retake_override_at = null, retake_override_by = null, retake_override_by_name = null, retake_override_reason = null
 where email = 'ada@example.test' and exam_id = (select v from ids where k='exam');
-- From here attempt 1 is treated as submitted automatically (time ran out).
update public.portal_exam_attempts set auto_submitted = true, auto_submit_reason = 'Submitted automatically when the time ran out.'
 where candidate_id = (select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')) and attempt_no = 1;
do $$ declare p jsonb; w jsonb; x jsonb; begin
  x := public.portal_exam_candidate_exams('ada@example.test','AHS-001');
  insert into r values ('a candidate with retakes left can retake', (x#>>'{exams,0,can_retake}')::boolean and (x#>>'{exams,0,attempts_allowed}')::int = 2);
  p := public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('e',64), null, null);
  insert into r values ('a retake starts as attempt 2', (p->>'attempt_no')::int = 2 and not (p->>'resumed')::boolean);
  w := public.portal_exam_proctor(repeat('e',64), 'tab_hidden', '{}'); perform pg_temp.age_events(repeat('e',64));
  w := public.portal_exam_proctor(repeat('e',64), 'face_missing', '{}'); perform pg_temp.age_events(repeat('e',64));
  w := public.portal_exam_proctor(repeat('e',64), 'looking_down', '{}');
  insert into r values ('flag-only mode counts warnings without submitting', (w->>'warnings')::int = 3 and not (w->>'submitted')::boolean and (w->>'flagged')::boolean);
  update public.portal_exam_attempts set deadline_at = now() - interval '5 minutes' where session_hash = repeat('e',64);
  insert into r values ('the sweep submits attempts whose time ran out', public.portal_exam_close_all_expired() = 1);
  begin perform public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('f',64), null, null);
    insert into r values ('no attempts are left after the allowed retakes', false);
  exception when others then insert into r values ('no attempts are left after the allowed retakes', sqlerrm like '%EXAM_ALREADY_SUBMITTED%'); end;
  x := public.portal_exam_candidate_exams('ada@example.test','AHS-001');
  insert into r values ('the attempt history lists both attempts', jsonb_array_length(x#>'{exams,0,history}') = 2 and not (x#>>'{exams,0,can_retake}')::boolean);
end $$;
insert into r select 'time-up submission records its reason', auto_submitted and auto_submit_reason like '%time ran out%' and attempt_no = 2
  from public.portal_exam_attempts a join public.portal_exam_candidates c on c.id = a.candidate_id where c.email = 'ada@example.test' and a.attempt_no = 2;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true);
select public.portal_exam_grant_retake((select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')), 1);
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
update public.portal_exams set closes_at = now() - interval '1 minute' where id = (select v from ids where k='exam');
do $$ begin perform public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('f',64), null, null);
  insert into r values ('retakes only start inside the opening and closing times', false);
exception when others then insert into r values ('retakes only start inside the opening and closing times', sqlerrm like '%EXAM_CLOSED%'); end $$;
update public.portal_exams set closes_at = now() + interval '1 day' where id = (select v from ids where k='exam');
do $$ declare p jsonb; begin
  p := public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('f',64), null, null);
  insert into r values ('a retake granted by staff starts as attempt 3', (p->>'attempt_no')::int = 3);
end $$;
-- integrity decisions on a flagged attempt (attempt 2 has 3 warnings)
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
do $$ declare a uuid; before numeric; x jsonb; begin
  select at.id, at.final_score into a, before from public.portal_exam_attempts at join public.portal_exam_candidates c on c.id = at.candidate_id where c.email = 'ada@example.test' and at.attempt_no = 1;
  begin perform public.portal_exam_integrity_decision(a, 'penalty', 1, ''); insert into r values ('a penalty needs a note', false);
  exception when others then insert into r values ('a penalty needs a note', sqlerrm like '%note%'); end;
  x := public.portal_exam_integrity_decision(a, 'penalty', 1, 'Looked at notes during the exam.');
  insert into r values ('a penalty deducts marks and is recorded', (x->>'final_score')::numeric = greatest(0, before - 1) and x->>'integrity_by_name' = 'Tutor One');
  begin perform public.portal_exam_integrity_decision(a, 'void', null, 'Someone else answered the questions.', true);
    insert into r values ('only an administrator can void with a retake once the exam is published', false);
  exception when others then insert into r values ('only an administrator can void with a retake once the exam is published', sqlerrm like '%Only an administrator%'); end;
  x := public.portal_exam_integrity_decision(a, 'void', null, 'Someone else answered the questions.', false);
  insert into r values ('voiding an attempt scores it 0', (x->>'final_score')::numeric = 0);
  x := public.portal_exam_integrity_decision(a, 'cleared', null, null);
  insert into r values ('clearing restores the marked score', (x->>'final_score')::numeric = before);
end $$;
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r values ('integrity decisions are audited', exists (select 1 from public.audit_log where action = 'portal_exam_integrity_decision'));
-- ---------- required answers and retakes after a missing document ----------
update public.portal_exams set all_required = true where id = (select v from ids where k='exam');
do $$ declare p jsonb; x jsonb; begin
  p := public.portal_exam_paper((select id from public.portal_exam_attempts where session_hash = repeat('f',64)));
  insert into r values ('the paper marks required questions', (p#>>'{questions,0,required}')::boolean and (p#>>'{exam,all_required}')::boolean);
  perform public.portal_exam_save(repeat('f',64), jsonb_build_object((select v from ids where k='q1')::text, 0), 1);
  begin perform public.portal_exam_submit(repeat('f',64), null, false); insert into r values ('a candidate cannot submit with required answers missing', false);
  exception when others then insert into r values ('a candidate cannot submit with required answers missing', sqlerrm like 'ANSWERS_REQUIRED%'); end;
  x := public.portal_exam_submit(repeat('f',64), null, true);
  insert into r values ('automatic submission goes through with missing answers', x->>'submitted_at' is not null);
end $$;
update public.portal_exams set document_required = true, retake_mode = 'fresh' where id = (select v from ids where k='exam');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true);
select public.portal_exam_grant_retake((select id from public.portal_exam_candidates where email = 'ada@example.test' and exam_id = (select v from ids where k='exam')), 3);
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
do $$ declare p jsonb; begin
  p := public.portal_exam_start('ada@example.test','AHS-001',(select v from ids where k='exam'), repeat('9',64), null, null);
  insert into r values ('a retake after a missing document keeps the earlier answers', (p->>'carried_over')::boolean and (p->>'document_missing_before')::boolean
    and p#>>array['answers', (select v from ids where k='q1')::text] = '0');
end $$;
update public.portal_exams set document_required = false, all_required = false where id = (select v from ids where k='exam');
insert into r values ('granting retakes is staff only', not has_function_privilege('anon','public.portal_exam_grant_retake(uuid,integer,text)','execute'));

-- ---------- document designs ----------
update public.institution_document_identity set stationery_style = 'modern_band', accent_color = 'navy', show_watermark = false where id;
insert into r select 'new document designs and accents can be selected', public.portal_exam_slip_identity()->>'stationery_style' = 'modern_band' and public.portal_exam_slip_identity()->>'accent_color' = 'navy';
do $$ begin
  begin update public.institution_document_identity set stationery_style = 'scanned_letterhead' where id; insert into r values ('unknown document designs are refused', false);
  exception when check_violation then insert into r values ('unknown document designs are refused', true); end;
end $$;

-- ---------- AI suggestion settings ----------
insert into r values ('AI runtime config is service-role only', not has_function_privilege('authenticated','public.ai_assist_runtime()','execute') and not has_function_privilege('anon','public.ai_assist_runtime()','execute'));
insert into r select 'AI is off by default', (public.ai_suggest_status()->>'enabled')::boolean = false;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
do $$ begin
  begin perform public.admin_save_ai_assist_settings('{"enabled":true}'); insert into r values ('only the super administrator can change AI settings', false);
  exception when others then insert into r values ('only the super administrator can change AI settings', sqlerrm like '%Super administrator%'); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true);
do $$ begin
  begin perform public.admin_save_ai_assist_settings('{"enabled":true,"provider":"openai","model":"gpt-4o-mini"}'); insert into r values ('AI cannot be enabled without a key', false);
  exception when others then insert into r values ('AI cannot be enabled without a key', sqlerrm like '%API key%'); end;
end $$;
do $$ declare s jsonb; begin
  s := public.admin_save_ai_assist_settings('{"enabled":true,"provider":"openai","model":"gpt-4o-mini","api_key":"sk-test-123456789"}');
  insert into r values ('admin view never returns the key', (s->>'key_set')::boolean and s::text not like '%sk-test%');
end $$;
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'status reports AI as on once configured', (public.ai_suggest_status()->>'enabled')::boolean;
insert into r select 'runtime reads the key from the vault', public.ai_assist_runtime()->>'api_key' = 'sk-test-123456789';

-- ---------- own exams only; one exam at a time (migration 085) ----------
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into public.portal_exams(id, title, duration_minutes, created_by) values
  ('00000000-0000-0000-0000-00000000aa01', 'Parallel A', 30, '00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-00000000aa02', 'Parallel B', 30, '00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-00000000aa03', 'Registered under another ID', 30, '00000000-0000-0000-0000-0000000000e1');
insert into public.portal_exam_questions(exam_id, kind, prompt, marks)
  select id, 'essay', 'Describe your approach.', 5 from public.portal_exams where id::text like '00000000-0000-0000-0000-00000000aa0%';
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values
  ('00000000-0000-0000-0000-00000000aa01', 'Twin Exams', 'twin@example.test', 'AHS-TWIN'),
  ('00000000-0000-0000-0000-00000000aa02', 'Twin Exams', 'twin@example.test', 'AHS-TWIN'),
  ('00000000-0000-0000-0000-00000000aa03', 'Twin Exams', 'twin@example.test', 'AHS-ALT');
select pg_temp.enrol('00000000-0000-0000-0000-00000000aa01', 'twin@example.test', 'AHS-TWIN') \g /dev/null
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true) \g /dev/null
select public.portal_exam_set_status(id, 'published') from public.portal_exams where id::text like '00000000-0000-0000-0000-00000000aa0%' \g /dev/null
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
do $$ declare x jsonb; begin
  x := public.portal_exam_candidate_exams('twin@example.test', 'AHS-TWIN');
  insert into r values ('sign-in shows every exam registered to that email and ID', jsonb_array_length(x->'exams') = 2);
  insert into r values ('sign-in never shows an exam registered under a different ID', not exists (select 1 from jsonb_array_elements(x->'exams') e where e->>'title' = 'Registered under another ID'));
  begin perform public.portal_exam_start('twin@example.test', 'AHS-TWIN', '00000000-0000-0000-0000-00000000aa03', repeat('c', 64), null, 'test');
    insert into r values ('an exam registered under another ID cannot be started', false);
  exception when others then insert into r values ('an exam registered under another ID cannot be started', sqlerrm like '%EXAM_NOT_ALLOWED%'); end;
  perform public.portal_exam_start('twin@example.test', 'AHS-TWIN', '00000000-0000-0000-0000-00000000aa01', repeat('a', 64), null, 'test');
  begin perform public.portal_exam_start('twin@example.test', 'AHS-TWIN', '00000000-0000-0000-0000-00000000aa02', repeat('b', 64), null, 'test');
    insert into r values ('a second exam cannot start while one is running', false);
  exception when others then insert into r values ('a second exam cannot start while one is running', sqlerrm like '%EXAM_ANOTHER_IN_PROGRESS%'); end;
  x := public.portal_exam_start('twin@example.test', 'AHS-TWIN', '00000000-0000-0000-0000-00000000aa01', repeat('d', 64), null, 'test');
  insert into r values ('the running exam can still be resumed', (x->>'resumed')::boolean is true);
  update public.portal_exam_attempts set status = 'submitted', submitted_at = now() where exam_id = '00000000-0000-0000-0000-00000000aa01';
  perform public.portal_exam_start('twin@example.test', 'AHS-TWIN', '00000000-0000-0000-0000-00000000aa02', repeat('e', 64), null, 'test');
  insert into r values ('the next exam starts once the first is submitted', exists (select 1 from public.portal_exam_attempts where exam_id = '00000000-0000-0000-0000-00000000aa02' and status = 'in_progress'));
end $$;

-- ---------- complete candidate removal and candidate search (migration 086) ----------
insert into public.portal_exams(id, title, duration_minutes, created_by) values
  ('00000000-0000-0000-0000-00000000aa04', 'Draft for removal', 30, '00000000-0000-0000-0000-0000000000e1');
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values
  ('00000000-0000-0000-0000-00000000aa04', 'Draft Person', 'draftp@example.test', 'AHS-DRAFTP');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true) \g /dev/null
do $$ declare x jsonb; begin
  x := public.portal_exam_candidate_search('00000000-0000-0000-0000-00000000aa04', 'twin');
  insert into r values ('search finds candidates of every exam', exists (select 1 from jsonb_array_elements(x->'rows') e where e->>'email' = 'twin@example.test' and e->>'kind' = 'student'));
  x := public.portal_exam_candidate_search('00000000-0000-0000-0000-00000000aa04', 'draftp', 'on_exam');
  insert into r values ('search marks people already on the exam', (x->'rows'->0->>'on_exam')::boolean and (x->'counts'->>'on_exam')::int = 1);
  x := public.portal_exam_candidate_search('00000000-0000-0000-0000-00000000aa04', '', 'not_registered');
  insert into r values ('a filter lists people without typing', (x->>'total')::int >= 1 and not exists (select 1 from jsonb_array_elements(x->'rows') e where e->>'kind' <> 'not_registered'));
  x := public.portal_exam_remove_candidate((select id from public.portal_exam_candidates where email = 'draftp@example.test'));
  insert into r values ('a tutor can remove a candidate before publishing', (x->>'removed')::boolean and not exists (select 1 from public.portal_exam_candidates where email = 'draftp@example.test'));
  begin perform public.portal_exam_remove_candidate((select id from public.portal_exam_candidates where exam_id = '00000000-0000-0000-0000-00000000aa01'), 'Registered by mistake');
    insert into r values ('a tutor cannot remove a candidate after publishing', false);
  exception when others then insert into r values ('a tutor cannot remove a candidate after publishing', sqlerrm like '%Only an administrator%'); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true) \g /dev/null
do $$ declare x jsonb; cid uuid := (select id from public.portal_exam_candidates where exam_id = '00000000-0000-0000-0000-00000000aa01'); begin
  begin perform public.portal_exam_remove_candidate(cid, null); insert into r values ('removing a candidate who started needs a reason', false);
  exception when others then insert into r values ('removing a candidate who started needs a reason', sqlerrm like '%reason%'); end;
  begin perform public.portal_exam_remove_candidate((select id from public.portal_exam_candidates where exam_id = '00000000-0000-0000-0000-00000000aa02'), 'Registered by mistake');
    insert into r values ('a candidate cannot be removed while sitting the exam', false);
  exception when others then insert into r values ('a candidate cannot be removed while sitting the exam', sqlerrm like '%sitting the exam right now%'); end;
  x := public.portal_exam_remove_candidate(cid, 'Registered by mistake');
  insert into r values ('an administrator can remove a candidate and their attempts', (x->>'attempts_removed')::int = 1
    and not exists (select 1 from public.portal_exam_attempts where exam_id = '00000000-0000-0000-0000-00000000aa01'));
end $$;
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'a removed candidate no longer sees that exam at sign-in',
  not exists (select 1 from jsonb_array_elements(public.portal_exam_candidate_exams('twin@example.test', 'AHS-TWIN')->'exams') e where e->>'title' = 'Parallel A');
insert into r select 'the removal audit entry holds no email or name',
  exists (select 1 from public.audit_log where action = 'exam_candidate.removed') and not exists (select 1 from public.audit_log where action = 'exam_candidate.removed' and (note ilike '%twin%' or note ilike '%@%'));

-- ---------- internal registration and approval (migration 087) ----------
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000b7', 'newbie@example.test');
insert into public.profiles(id, email, full_name) values ('00000000-0000-0000-0000-0000000000b7', 'newbie@example.test', 'New Bie')
  on conflict (id) do update set email = excluded.email;
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values
  ('00000000-0000-0000-0000-00000000aa04', 'New Bie', 'newbie@example.test', 'TEMP-NB1');
do $$ declare x jsonb; app uuid; v_course text := (select code from public.courses limit 1); v_intake uuid := (select id from public.intakes limit 1); begin
  x := public.internal_register_student('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-0000000000b7',
    'New Bie', 'newbie@example.test', null, (select category from public.courses where code = v_course), array[v_course], v_intake);
  app := (x->>'application_id')::uuid;
  insert into r values ('internal registration creates a submitted application with no ID yet',
    exists (select 1 from public.applications where id = app and status = 'submitted' and student_id is null and form_data->>'source' = 'internal_registration'));
  begin perform public.internal_register_student('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-0000000000b7',
    'New Bie', 'newbie@example.test', null, null, array[v_course], v_intake);
    insert into r values ('a person cannot be registered twice', false);
  exception when others then insert into r values ('a person cannot be registered twice', sqlerrm like '%waiting for admission approval%'); end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  x := public.portal_exam_candidate_search('00000000-0000-0000-0000-00000000aa04', 'newbie');
  insert into r values ('search shows the registration as awaiting approval', x->'rows'->0->>'kind' = 'pending_registration');
  perform set_config('request.jwt.claim.sub', '', true);
  update public.applications set admission_decision = 'approved', status = 'approved', reviewed_at = now() where id = app;
  insert into r values ('approval issues the student ID', exists (select 1 from public.applications where id = app and student_id like 'AHCT%'));
  insert into r values ('approval makes the admission letter available',
    exists (select 1 from public.student_documents where application_id = app and document_key = 'admission_letter' and status = 'available'));
  insert into r values ('approval queues the portal account activation',
    exists (select 1 from public.student_account_activations where user_id = '00000000-0000-0000-0000-0000000000b7' and done_at is null));
  insert into r values ('the new student ID becomes the exam sign-in',
    exists (select 1 from public.portal_exam_candidates c join public.applications a on a.id = app where c.email = 'newbie@example.test' and c.candidate_ref = a.student_id));
end $$;
insert into r select 'the new student ID signs in to the Exam Portal',
  (select count(*) from public.portal_exam_candidates c join public.applications a on a.form_data->>'source' = 'internal_registration' and a.user_id = '00000000-0000-0000-0000-0000000000b7'
    where c.email = 'newbie@example.test' and c.candidate_ref = a.student_id) = 1;

-- ---------- open and close control (migration 088) ----------
insert into public.portal_exams(id, title, duration_minutes, created_by) values
  ('00000000-0000-0000-0000-00000000aa05', 'Control test', 60, '00000000-0000-0000-0000-0000000000e1');
insert into public.portal_exam_questions(exam_id, kind, prompt, marks, position) values ('00000000-0000-0000-0000-00000000aa05', 'essay', 'Explain.', 5, 1);
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values
  ('00000000-0000-0000-0000-00000000aa05', 'Ctl Person', 'ctl@example.test', 'AHS-CTL');
select pg_temp.enrol('00000000-0000-0000-0000-00000000aa05', 'ctl@example.test', 'AHS-CTL') \g /dev/null
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true) \g /dev/null
do $$ declare x jsonb; begin
  begin perform public.portal_exam_open('00000000-0000-0000-0000-00000000aa05', now() + interval '30 minutes');
    insert into r values ('opening needs at least the time allowed before closing', false);
  exception when others then insert into r values ('opening needs at least the time allowed before closing', sqlerrm like '%time allowed%'); end;
  x := public.portal_exam_open('00000000-0000-0000-0000-00000000aa05', now() + interval '3 hours');
  insert into r values ('a tutor can open a draft exam: published and open now',
    exists (select 1 from public.portal_exams where id = '00000000-0000-0000-0000-00000000aa05' and status = 'published' and opens_at <= now() and closes_at > now()));
  x := public.portal_exam_control_list();
  insert into r values ('the control list shows the exam as open',
    exists (select 1 from jsonb_array_elements(x->'exams') e where e->>'id' = '00000000-0000-0000-0000-00000000aa05' and e->>'state' = 'open'));
  begin perform public.portal_exam_close_now('00000000-0000-0000-0000-00000000aa05', 'Wrong date set');
    insert into r values ('only an administrator can close an exam early', false);
  exception when others then insert into r values ('only an administrator can close an exam early', sqlerrm like '%Only an administrator%'); end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true) \g /dev/null
do $$ declare x jsonb; begin
  begin perform public.portal_exam_close_now('00000000-0000-0000-0000-00000000aa05', 'no');
    insert into r values ('closing early needs a reason', false);
  exception when others then insert into r values ('closing early needs a reason', sqlerrm like '%reason%'); end;
  x := public.portal_exam_close_now('00000000-0000-0000-0000-00000000aa05', 'Wrong date set');
  insert into r values ('an administrator can close an exam early',
    exists (select 1 from public.portal_exams where id = '00000000-0000-0000-0000-00000000aa05' and status = 'closed' and closes_at <= now()));
end $$;
select set_config('request.jwt.claim.sub','',true) \g /dev/null
update public.portal_exams set opens_at = now() - interval '3 hours', closes_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-00000000aa03';
select public.portal_exam_close_elapsed() \g /dev/null
insert into r select 'an exam closes by itself when its closing time passes',
  exists (select 1 from public.portal_exams where id = '00000000-0000-0000-0000-00000000aa03' and status = 'closed');

-- ---------- published exams are administrator-only (migration 084) ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true) \g /dev/null
do $$ declare ex uuid := (select v from ids where k='exam'); begin
  begin update public.portal_exams set instructions = 'Changed by the tutor' where id = ex; insert into r values ('a tutor cannot change a published exam', false);
  exception when others then insert into r values ('a tutor cannot change a published exam', sqlerrm like '%Only an administrator can change its settings%'); end;
  perform pg_temp.enrol(ex, 'late@example.test', 'AHS-LATE');
  begin insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values (ex, 'Late Comer', 'late@example.test', 'AHS-LATE');
    insert into r values ('a tutor cannot add candidates to a published exam', false);
  exception when others then insert into r values ('a tutor cannot add candidates to a published exam', sqlerrm like '%Only an administrator can change its candidates%'); end;
  begin insert into public.portal_exam_questions(exam_id, kind, prompt, marks) values (ex, 'essay', 'Extra question', 5);
    insert into r values ('a tutor cannot add questions to a published exam', false);
  exception when others then insert into r values ('a tutor cannot add questions to a published exam', true); end;
  begin perform public.portal_exam_set_status(ex, 'draft'); insert into r values ('a tutor cannot unpublish an exam', false);
  exception when others then insert into r values ('a tutor cannot unpublish an exam', true); end;
  begin delete from public.portal_exams where id = ex; exception when others then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true) \g /dev/null
update public.portal_exams set instructions = 'Corrected by the administrator' where id = (select v from ids where k='exam');
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'a tutor cannot delete a published exam', exists (select 1 from public.portal_exams where id = (select v from ids where k='exam'));
insert into r select 'an administrator can correct a published exam', instructions = 'Corrected by the administrator' from public.portal_exams where id = (select v from ids where k='exam');

-- ---------- administrator time extensions (migration 083) ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true) \g /dev/null
with e as (insert into public.portal_exams(title, duration_minutes) values ('Time Extension Test', 30) returning id) insert into ids select 'tx_exam', id from e;
select pg_temp.enrol((select v from ids where k='tx_exam'), 'tim.extra@example.test', 'AHS-TX1') \g /dev/null
with c as (insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) values ((select v from ids where k='tx_exam'), 'Tim Extra', 'tim.extra@example.test', 'AHS-TX1') returning id) insert into ids select 'tx_cand', id from c;
with a as (insert into public.portal_exam_attempts(exam_id, candidate_id, deadline_at, session_expires_at)
  values ((select v from ids where k='tx_exam'), (select v from ids where k='tx_cand'), now() + interval '10 minutes', now() + interval '20 minutes') returning id) insert into ids select 'tx_att', id from a;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e3',true);
do $$ begin perform public.portal_exam_extend_time((select v from ids where k='tx_exam'), null, 15, null, null, 'Power cut in the hall');
  insert into r values ('only an administrator can extend exam time', false);
exception when others then insert into r values ('only an administrator can extend exam time', sqlerrm like 'Only an administrator%'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e4',true);
do $$ begin perform public.portal_exam_extend_time((select v from ids where k='tx_exam'), null, 15, null, null, '');
  insert into r values ('a time extension needs a reason', false);
exception when others then insert into r values ('a time extension needs a reason', sqlerrm like 'Give a reason%'); end $$;
do $$ declare x jsonb; begin
  x := public.portal_exam_extend_time((select v from ids where k='tx_exam'), now() + interval '2 days', 15, (select v from ids where k='tx_att'), 45, 'Power cut in the hall');
  insert into r values ('an administrator can add minutes, move the closing time and lengthen the time allowed after candidates start',
    (x->>'extended_attempts')::int = 1 and (x->>'duration_minutes')::int = 45 and (x->>'closes_at')::timestamptz > now() + interval '1 day');
end $$;
do $$ begin perform public.portal_exam_extend_time((select v from ids where k='tx_exam'), null, 0, null, 20, 'Shorter please');
  insert into r values ('the time allowed can only increase', false);
exception when others then insert into r values ('the time allowed can only increase', sqlerrm like 'The new time allowed must be between%'); end $$;
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null
insert into r select 'extra minutes move the running deadline and keep the session alive',
  deadline_at > now() + interval '24 minutes' and session_expires_at >= deadline_at + interval '10 minutes'
  from public.portal_exam_attempts where id = (select v from ids where k='tx_att');
insert into r select 'time extensions are audited', exists (select 1 from public.audit_log where action = 'portal_exam_time_extended' and note like '%Power cut in the hall%');
do $$ begin update public.portal_exams set duration_minutes = 60 where id = (select v from ids where k='tx_exam');
  insert into r values ('the time allowed stays locked outside an administrator extension', false);
exception when others then insert into r values ('the time allowed stays locked outside an administrator extension', sqlerrm like 'The time allowed%'); end $$;
insert into r select 'time extensions are not open to anonymous callers', not has_function_privilege('anon','public.portal_exam_extend_time(uuid,timestamptz,integer,uuid,integer,text)','execute');

-- ---------- appearance ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
select public.save_my_appearance('{"theme":"dark","text":"lg","accent":"<script>","extra":"x"}');
insert into r select 'appearance keeps only known values', public.my_appearance() = '{"text":"lg","theme":"dark"}'::jsonb;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
insert into r select 'appearance is private to each person', public.my_appearance() = '{}'::jsonb;
reset role; select set_config('request.jwt.claim.sub','',true) \g /dev/null

select case when ok then 'PASS  ' else 'FAIL  ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'exam portal regression failed'; end if; end $$;
rollback;
