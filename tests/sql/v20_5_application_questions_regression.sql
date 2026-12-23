-- V20.5: editable application questions (migration 094).
-- Runs after every migration (scripts/test-sql.sh), inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb);
grant all on s to authenticated, anon, service_role;

insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000005a1','admin@v205.test'), ('00000000-0000-0000-0000-0000000005a2','reg@v205.test'),
  ('00000000-0000-0000-0000-0000000005a3','academic@v205.test'), ('00000000-0000-0000-0000-0000000005a4','applicant@v205.test'),
  ('00000000-0000-0000-0000-0000000005a5','other@v205.test');
insert into public.staff(id, full_name, email, role, status) values
  ('00000000-0000-0000-0000-0000000005a1','Admin One','admin@v205.test','administrator','approved'),
  ('00000000-0000-0000-0000-0000000005a2','Registrar One','reg@v205.test','registrar','approved'),
  ('00000000-0000-0000-0000-0000000005a3','Academic One','academic@v205.test','academic','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V205-REV','Revit','V205 Beginner',1000), ('V205-GD','Graphic Design','V205 Other',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active)
  values ('00000000-0000-0000-0000-0000000005b1','V205 intake',2031,1,now() - interval '1 day',now() + interval '9 days',true);
insert into public.applications(id, user_id, intake_id, status)
  values ('00000000-0000-0000-0000-0000000005c1','00000000-0000-0000-0000-0000000005a4','00000000-0000-0000-0000-0000000005b1','draft');

-- One definition used throughout: a question for everyone, one for a course, one for a category, one hidden.
insert into s values ('def', '{"core":{"surname":{"label":" Family name ","help":"As on your certificate"},"password":{"label":"x"}},"questions":[
 {"id":"q_aaaaaa","type":"one","label":"How did you hear about us?","options":["Friend"," Friend ","Facebook",""],"step":"about","required":true},
 {"id":"q_bbbbbb","type":"yesno","label":"Do you have a laptop?","step":"contact","required":true,"courses":["V205-REV"]},
 {"id":"q_cccccc","type":"many","label":"Which tools have you used?","options":["Pen","Brush"],"step":"photo","categories":["V205 Other"]},
 {"id":"q_dddddd","type":"short","label":"Hidden one","step":"about","required":true,"on":false},
 {"id":"q_eeeeee","type":"date","label":"When could you start?","step":"about"},
 {"id":"q_ffffff","type":"number","label":"Years of experience","step":"about"}]}');

set local role authenticated;

-- ---------- who may edit ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a3',true) \g /dev/null
do $$ begin perform public.application_form_save((select v from s where k='def')); insert into r values ('academic staff cannot change the questions', false);
exception when others then insert into r values ('academic staff cannot change the questions', sqlstate = '42501'); end $$;
do $$ begin perform public.application_form_admin(); insert into r values ('academic staff cannot open drafts', false);
exception when others then insert into r values ('academic staff cannot open drafts', sqlstate = '42501'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a4',true) \g /dev/null
do $$ begin perform public.application_form_save((select v from s where k='def'), null, true); insert into r values ('an applicant cannot change the questions', false);
exception when others then insert into r values ('an applicant cannot change the questions', sqlstate = '42501'); end $$;
do $$ begin perform 1 from public.application_form_versions; insert into r values ('the versions table is closed to direct reading', false);
exception when others then insert into r values ('the versions table is closed to direct reading', sqlstate = '42501'); end $$;

-- ---------- registrar: draft ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a2',true) \g /dev/null
insert into s select 'draft', public.application_form_save((select v from s where k='def'));
insert into r select 'a registrar can save a draft', (select v->>'status' from s where k='draft') = 'draft';
insert into r select 'wording is trimmed and unknown protected names are dropped', (select v->'definition'->'core' from s where k='draft') = '{"surname":{"label":"Family name","help":"As on your certificate"}}';
insert into r select 'repeated and blank choices are removed, in order', (select v->'definition'->'questions'->0->'options' from s where k='draft') = '["Friend","Facebook"]';
insert into r select 'a draft is not shown to applicants', public.application_form_get() is null;
do $$ begin perform public.application_form_save((select v from s where k='def')); insert into r values ('a draft changed by someone else is not overwritten', false);
exception when others then insert into r values ('a draft changed by someone else is not overwritten', sqlerrm like 'Someone else changed this draft (Registrar One)%'); end $$;

-- ---------- refused definitions ----------
create function pg_temp.refused(p jsonb, p_like text) returns boolean language plpgsql as $$
begin perform public.application_form_save(p, (select (v->>'updated_at')::timestamptz from s where k='draft')); return false;
exception when others then return sqlerrm like p_like; end $$;
insert into r select 'a password question is refused', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"short","label":"Your email password","step":"about"}]}', 'Do not ask for passwords%');
insert into r select 'a BVN question is refused', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"number","label":"What is your BVN?","step":"about"}]}', 'Do not ask for passwords%');
insert into r select 'ordinary words that contain "pin" are allowed', not pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"short","label":"Your opinion of our training","step":"about"}]}', '%');
update s set v = v || jsonb_build_object('updated_at', (select x->>'updated_at' from jsonb_array_elements(public.application_form_admin()->'versions') x where x->>'status'='draft')) where k='draft';
insert into r select 'a choice question needs two choices', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"one","label":"Pick","options":["A","A"],"step":"about"}]}', 'Give "Pick" between 2 and 20%');
insert into r select 'an empty question is refused', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"short","label":"  ","step":"about"}]}', 'Write the question%');
insert into r select 'an unknown type is refused', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"file","label":"CV","step":"about"}]}', 'Choose an answer type%');
insert into r select 'two questions cannot share an id', pg_temp.refused('{"questions":[{"id":"q_aaaaaa","type":"short","label":"A","step":"about"},{"id":"q_aaaaaa","type":"short","label":"B","step":"about"}]}', '%could not be saved%');
insert into r select 'more than 20 questions are refused', pg_temp.refused(jsonb_build_object('questions', (select jsonb_agg(jsonb_build_object('id','q_'||lpad(n::text,6,'0'),'type','short','label','Q','step','about')) from generate_series(1,21) n)), 'Keep to 20%');

-- ---------- publish ----------
insert into s select 'pub', public.application_form_save((select v from s where k='def'), (select (v->>'updated_at')::timestamptz from s where k='draft'), true);
insert into r select 'publishing turns the draft into the live version', (select v->>'status' from s where k='pub') = 'published';
set local role anon;
insert into r select 'visitors read the live questions without the hidden one', jsonb_array_length(public.application_form_get()->'questions') = 5 and public.application_form_get()::text not like '%Hidden one%';
set local role authenticated;

-- ---------- answers ----------
create function pg_temp.answer(p_courses text[], p_answers jsonb, p_version bigint default null) returns text language plpgsql as $$
begin return public.save_application_answers('00000000-0000-0000-0000-0000000005c1', coalesce(p_version, (select (v->>'id')::bigint from s where k='pub')), p_courses, p_answers)::text;
exception when others then return 'ERR ' || sqlerrm; end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a5',true) \g /dev/null
insert into r select 'another person cannot answer for this application', pg_temp.answer('{V205-REV}', '{}') = 'ERR Application not found';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a4',true) \g /dev/null
insert into r select 'a required question must be answered', pg_temp.answer('{V205-REV}', '{"q_bbbbbb":"Yes"}') = 'ERR Please answer: How did you hear about us?';
insert into r select 'a course question is required for that course', pg_temp.answer('{V205-REV}', '{"q_aaaaaa":"Friend"}') = 'ERR Please answer: Do you have a laptop?';
insert into r select 'and is not asked for another course, even if an answer is sent', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend","q_bbbbbb":"Yes"}')::jsonb = '[{"id":"q_aaaaaa","label":"How did you hear about us?","type":"one","value":"Friend"}]';
insert into r select 'a category question keeps only listed choices', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend","q_cccccc":["Brush","Hammer","Pen"]}')::jsonb->1->'value' = '["Pen","Brush"]';
insert into r select 'an answer outside the choices is refused', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Radio"}') like 'ERR Choose one of the answers%';
insert into r select 'yes/no accepts only yes or no', pg_temp.answer('{V205-REV}', '{"q_aaaaaa":"Friend","q_bbbbbb":"Maybe"}') like 'ERR Choose Yes or No%';
insert into r select 'a date that does not exist is refused', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend","q_eeeeee":"2031-02-31"}') like 'ERR Enter a valid date%';
insert into r select 'a number must be a number', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend","q_ffffff":"two"}') like 'ERR Enter a number%';
insert into r select 'no course chosen: only questions for everyone', pg_temp.answer(null, '{"q_aaaaaa":"Friend"}') not like 'ERR%';
insert into r select 'an unknown version is refused kindly', pg_temp.answer('{V205-GD}', '{}', 999999) like 'ERR The application questions have changed%';
insert into r select 'answers with the wording asked are saved', pg_temp.answer('{V205-REV}', '{"q_aaaaaa":"Facebook","q_bbbbbb":"No","q_eeeeee":"2031-02-28","q_ffffff":3}') not like 'ERR%';
insert into r select 'and are on the application', (select jsonb_array_length(extra_answers) from public.applications where id = '00000000-0000-0000-0000-0000000005c1') = 4;

-- ---------- a later version ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a1',true) \g /dev/null
insert into s select 'pub2', public.application_form_save('{"questions":[{"id":"q_aaaaaa","type":"short","label":"Changed wording","step":"about","required":true}]}', null, true);
insert into r select 'an administrator can publish straight away', (select v->>'status' from s where k='pub2') = 'published';
insert into r select 'only one version is live and earlier ones are kept', (select count(*) filter (where x->>'status'='published') = 1 and count(*) filter (where x->>'status'='superseded') = 1 from jsonb_array_elements(public.application_form_admin()->'versions') x);
insert into r select 'nothing to discard', not public.application_form_discard_draft();
insert into s select 'draft2', public.application_form_save('{"questions":[]}');
insert into r select 'a draft can be discarded and the live version stays', public.application_form_discard_draft() and public.application_form_get()->'questions'->0->>'label' = 'Changed wording';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000005a4',true) \g /dev/null
insert into r select 'an earlier application keeps the wording it was asked', (select extra_answers->0->>'label' from public.applications where id = '00000000-0000-0000-0000-0000000005c1') = 'How did you hear about us?';
insert into r select 'someone part-way through can finish on the version they were shown', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend"}') not like 'ERR%';
reset role;
update public.application_form_versions set superseded_at = now() - interval '2 days' where status = 'superseded';
update public.applications set status = 'submitted' where id = '00000000-0000-0000-0000-0000000005c1';
set local role authenticated;
insert into r select 'answers cannot change after submission', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend"}') = 'ERR Your details can no longer be changed';
reset role; update public.applications set status = 'draft' where id = '00000000-0000-0000-0000-0000000005c1'; set local role authenticated;
insert into r select 'a version replaced days ago is refused', pg_temp.answer('{V205-GD}', '{"q_aaaaaa":"Friend"}') like 'ERR The application questions have changed%';

-- ---------- audit and grants ----------
reset role;
insert into r select 'drafts and publishing are in the activity log', (select count(*) filter (where action = 'application_questions.published') = 2 and bool_or(actor_name = 'Registrar One') and bool_or(action = 'application_questions.draft_discarded') from public.audit_log where action like 'application_questions.%');
insert into r select 'visitors can only read the live questions', has_function_privilege('anon','public.application_form_get()','execute')
  and not has_function_privilege('anon','public.application_form_save(jsonb,timestamptz,boolean)','execute') and not has_function_privilege('anon','public.application_form_admin()','execute')
  and not has_function_privilege('anon','public.save_application_answers(uuid,bigint,text[],jsonb)','execute') and not has_function_privilege('authenticated','public.application_form_editor()','execute');

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.5 application question regression failures'; end if; end $$;
rollback;
