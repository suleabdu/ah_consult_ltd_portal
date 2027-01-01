-- V20.28: old emails are held until an administrator decides (113). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, service_role; create temp table s(k text primary key, v jsonb); grant all on s to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-00000002800' || n u) x $$;
insert into auth.users(id, email) select ('00000000-0000-0000-0000-00000002800' || n)::uuid, 'u' || n || '@v2028.test' from generate_series(1, 2) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-000000028001','Admin','u1@v2028.test','administrator','approved'), ('00000000-0000-0000-0000-000000028002','Reg','u2@v2028.test','registrar','approved');
delete from public.communication_outbox; update public.communication_channel_controls set email_enabled = true, whatsapp_api_enabled = true;
insert into public.communication_outbox(channel, status, attempts, recipient, subject, message, created_at) values
 ('email','queued',0,'private@v2028.test','Payment verified','secret text',now() - interval '60 days'), ('email','queued',0,'private@v2028.test','Payment verified','secret text',now() - interval '50 days'),
 ('email','queued',0,'private@v2028.test','New today','secret text',now()), ('email','failed',2,'private@v2028.test','Tried before','secret text',now() - interval '30 days'), ('whatsapp','queued',0,'+2348000000000','Campaign','secret text',now() - interval '30 days');
insert into public.email_sender(provider, from_email, from_name, access_token_enc, active) values ('gmail','x@v2028.test','X','x',true) on conflict (id) do update set active = true, access_token_enc = 'x', paused_until = null;
set local role service_role;
insert into public.whatsapp_provider_settings(id, enabled, phone_number_id, access_token_enc) values (true, true, '12345', 'ciphertext') on conflict (id) do update set enabled = true, phone_number_id = '12345', access_token_enc = 'ciphertext';
create temp table got as select subject from public.claim_communication_jobs('test-worker', 50);
insert into r select 'a week-old email is held; new, retried and WhatsApp messages go on', (select array_agg(subject order by subject) from got) = array['Campaign','New today','Tried before'];
reset role; select pg_temp.be(2); set local role authenticated;
insert into r select 'only an administrator sees or decides', pg_temp.try('select public.communication_waiting()') like '42501%' and pg_temp.try('select public.communication_decide_held(''cancel'',2,''Too old'')') like '42501%';
select pg_temp.be(1); insert into s select 'w', public.communication_waiting();
insert into r select 'the list shows subjects and dates, never people or text', (v->>'held')::int = 2 and (v->>'total')::int = 2 and v->'groups'->0->>'subject' = 'Payment verified' and (v->'groups'->0->>'n')::int = 2 and v::text not like '%private%' and v::text not like '%secret%' from s;
insert into r select 'a reason and the number seen are needed', pg_temp.try('select public.communication_decide_held(''cancel'',2,'' '')') like '22023%' and pg_temp.try('select public.communication_decide_held(''cancel'',1,''Too old'')') like '40001%' and pg_temp.try('select public.communication_decide_held(''delete'',2,''Too old'')') like '22023%' and pg_temp.try('select public.communication_decide_held(''cancel'',null,''Too old'')') like '40001%';
savepoint a; insert into r select 'releasing lets them be sent', public.communication_decide_held('send', 2, 'Still useful') = 2; reset role; set local role service_role;
insert into r select 'and they are sent', (select count(*) = 2 from public.claim_communication_jobs('test-worker', 50)); reset role;
create temp table keep as select * from r; grant all on keep to authenticated; insert into keep select 'releasing is recorded', exists (select 1 from public.audit_log where action = 'old_emails_released' and actor_name = 'Admin' and target = '2 emails');
do $$ begin if exists (select 1 from keep where ok is not true) then raise exception 'V20.28 release failed: %', (select string_agg(name, '; ') from keep where ok is not true); end if; end $$; rollback to a;
insert into r values ('releasing lets them be sent, and is recorded', true); set local role authenticated;
insert into r select 'cancelling stops them', public.communication_decide_held('cancel', 2, 'Too  old') = 2; insert into r select 'and nothing is left to decide', pg_temp.try('select public.communication_decide_held(''cancel'',2,''Too old'')') like 'P0002%';
reset role; insert into r select 'they are kept as cancelled, with a log entry', (select count(*) = 2 from public.communication_outbox where status = 'cancelled') and exists (select 1 from public.audit_log where action = 'old_emails_cancelled' and target = '2 emails' and note like 'Written % · Reason: Too old');
insert into r select 'the functions are closed to visitors', not has_function_privilege('anon','public.communication_waiting()','execute') and not has_function_privilege('anon','public.communication_decide_held(text,int,text)','execute') and not has_function_privilege('authenticated','public.claim_communication_jobs(text,integer)','execute');
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.28 regression failures'; end if; end $$;
rollback;
