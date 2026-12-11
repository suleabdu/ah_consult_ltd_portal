-- Exam Portal (results, supervision), document designs, AI suggestion settings and
-- appearance preferences (migrations 073-077).
-- Runs on a database where every migration has been applied (scripts/test-sql.sh).
-- Everything happens inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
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
reset role;
insert into r values ('anon cannot read exams', not has_table_privilege('anon','public.portal_exams','select'));
insert into r values ('anon cannot read questions', not has_table_privilege('anon','public.portal_exam_questions','select'));
insert into r values ('candidate functions are service-role only',
  not has_function_privilege('anon','public.portal_exam_start(text,text,uuid,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.portal_exam_start(text,text,uuid,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.portal_exam_submit(text,jsonb,boolean)','execute'));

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
reset role;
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
reset role;
insert into r select 'publishing is audit logged', exists (select 1 from public.audit_log where action = 'portal_exam_results_published');
insert into r select 'candidate sees the released result', (x->>'graded_score')::numeric = 9 and x->>'feedback' = 'Good answer.' and (x->>'result_ready')::boolean
  from jsonb_array_elements(public.portal_exam_candidate_exams('ada@example.test','AHS-001')->'exams') x;
insert into r select 'result slip has score, percentage, reference and sections',
  x->>'state' = 'published' and (x#>>'{result,score}')::numeric = 9 and (x#>>'{result,percent}')::numeric = 90
  and x#>>'{result,slip_ref}' like 'AHX-%' and jsonb_array_length(x#>'{result,sections}') = 3
  from jsonb_array_elements(public.portal_exam_results('ada@example.test','AHS-001')->'exams') x;
insert into r select 'result slip never includes answers or keys', public.portal_exam_results('ada@example.test','AHS-001')::text not like '%Personal Protective%'
  and public.portal_exam_results('ada@example.test','AHS-001')::text not like '%"answers"%';
insert into r select 'wrong ID cannot check results', public.portal_exam_results('ada@example.test','WRONG') is null;
insert into r values ('result and supervision functions are service-role only',
  not has_function_privilege('anon','public.portal_exam_results(text,text)','execute') and not has_function_privilege('authenticated','public.portal_exam_results(text,text)','execute')
  and not has_function_privilege('anon','public.portal_exam_proctor(text,text,jsonb,text)','execute') and not has_function_privilege('authenticated','public.portal_exam_proctor(text,text,jsonb,text)','execute'));

-- ---------- supervision: warnings, then automatic submission ----------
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
  w := public.portal_exam_proctor(repeat('d',64), 'looking_away', '{}');
  insert into r values ('second incident is the final warning', (w->>'warnings')::int = 2 and not (w->>'submitted')::boolean);
  w := public.portal_exam_proctor(repeat('d',64), 'talking', '{}');
  insert into r values ('more than two warnings submits the exam', (w->>'submitted')::boolean);
end $$;
insert into r select 'automatic submission is recorded with its reason and log',
  a.status = 'submitted' and a.auto_submitted and a.auto_submit_reason like 'Submitted automatically after 3%' and jsonb_array_length(a.proctor_events) = 3 and (a.device_check->>'noise_db')::int = -52
  from public.portal_exam_attempts a join public.portal_exam_candidates c on c.id = a.candidate_id where c.email = 'ben@example.test';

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
reset role;
insert into r select 'status reports AI as on once configured', (public.ai_suggest_status()->>'enabled')::boolean;
insert into r select 'runtime reads the key from the vault', public.ai_assist_runtime()->>'api_key' = 'sk-test-123456789';

-- ---------- appearance ----------
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',true);
select public.save_my_appearance('{"theme":"dark","text":"lg","accent":"<script>","extra":"x"}');
insert into r select 'appearance keeps only known values', public.my_appearance() = '{"text":"lg","theme":"dark"}'::jsonb;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',true);
insert into r select 'appearance is private to each person', public.my_appearance() = '{}'::jsonb;
reset role;

select case when ok then 'PASS  ' else 'FAIL  ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'exam portal regression failed'; end if; end $$;
rollback;
