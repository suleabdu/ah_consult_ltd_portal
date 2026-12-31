-- V20.36: the email sender set in Settings (126). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-00000003600' || n u) x $$;
insert into auth.users(id, email) select ('00000000-0000-0000-0000-00000003600' || n)::uuid, 'u' || n || '@v2036e.test' from generate_series(1, 2) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-000000036001','Admin','u1@v2036e.test','administrator','approved'), ('00000000-0000-0000-0000-000000036002','Reg','u2@v2036e.test','registrar','approved');
delete from public.communication_outbox; delete from public.email_sender; update public.communication_channel_controls set email_enabled = true;
insert into public.communication_outbox(channel, status, recipient, subject, message, created_at) values ('email','queued','a@v2036e.test','New one','x',now()), ('email','queued','b@v2036e.test','New two','x',now()), ('email','queued','c@v2036e.test','Old','x',now() - interval '30 days');
create function pg_temp.sender(on_ boolean) returns void language sql as $$ insert into public.email_sender(provider, from_email, from_name, access_token_enc, secret_hint, active) values ('gmail','office@v2036e.test','Hub','ciphertext','••••ab',on_)
  on conflict (id) do update set active = on_, access_token_enc = 'ciphertext', paused_until = null, last_error = null $$;

insert into r select 'without a sender no email is taken', (select count(*) = 0 from public.claim_communication_jobs('test-worker', 50));
select pg_temp.sender(false);
insert into r select 'a saved sender that is off sends nothing', (select count(*) = 0 from public.claim_communication_jobs('test-worker', 50));
update public.communication_worker_key set url = 'https://x.test/functions/v1/communication-worker';
insert into r select 'the job does not wake the worker while it is off', not public.communication_kick();
insert into r select 'the worker key is long, and only the right one is accepted', (select length(token) = 64 and public.communication_worker_allowed(token) and not public.communication_worker_allowed(left(token, 63) || 'x') and not public.communication_worker_allowed('') and not public.communication_worker_allowed(null) from public.communication_worker_key);
insert into r select 'the job runs every minute', exists (select 1 from cron.job where jobname = 'communication-send' and schedule = '* * * * *');

select pg_temp.be(2); set local role authenticated;
insert into r select 'only an administrator sees or changes it', pg_temp.try('select public.email_sender_get()') like '42501%' and pg_temp.try('select public.email_sender_start(''send'',2)') like '42501%' and pg_temp.try('select public.email_sender_stop(true)') like '42501%';
select pg_temp.be(1);
insert into r select 'nobody signed in can read the tables', pg_temp.try('select 1 from public.email_sender') like '42501%' and pg_temp.try('select 1 from public.communication_worker_key') like '42501%' and pg_temp.try('update public.email_sender set active = true') like '42501%';
insert into r select 'the administrator sees the sender, not the password', v->'sender'->>'from_email' = 'office@v2036e.test' and (v->>'waiting')::int = 2 and v::text not like '%ciphertext%' from (select public.email_sender_get() v) x;
insert into r select 'the choice and the number seen are needed', pg_temp.try('select public.email_sender_start(''maybe'',2)') like '22023%' and pg_temp.try('select public.email_sender_start(''send'',1)') like '40001%';
insert into r select 'turning on and cancelling what waits', public.email_sender_start('cancel', 2) = 2; reset role;
insert into r select 'they are cancelled, the old one still waits for its own decision', (select array_agg(status order by subject) = array['cancelled','cancelled','queued'] from public.communication_outbox);
insert into r select 'nothing to send: the worker is left alone', not public.communication_kick();
insert into public.communication_outbox(channel, status, recipient, subject, message) values ('email','queued','d@v2036e.test','Later','x');
insert into r select 'a new email wakes the worker', public.communication_kick();
select public.email_sender_result('The mailbox refused the sign-in.');
insert into r select 'a refusing mailbox pauses sending', not public.communication_kick() and (select count(*) = 0 from public.claim_communication_jobs('test-worker', 50));
do $$ begin perform public.system_alert_scan(); end $$;
insert into r select 'and administrators are told', exists (select 1 from public.system_alerts where key = 'email_sender_failing');
update public.email_sender set paused_until = now() - interval '1 second';
insert into r select 'it is tried again after the pause', (select array_agg(subject) = array['Later'] from public.claim_communication_jobs('test-worker', 50));
update public.communication_outbox set locked_at = now() - interval '20 minutes' where subject = 'Later';
insert into r select 'an interrupted email wakes the worker', public.communication_kick();
insert into r select 'an interrupted email is tried again', (select status = 'failed' from public.communication_outbox where subject = 'Later');
select public.email_sender_result(null);
insert into r select 'a good send clears the problem', (select last_error is null and paused_until is null from public.email_sender);
set local role authenticated; select public.email_sender_stop(true); reset role;
insert into r select 'removing it deletes the password and is recorded', not exists (select 1 from public.email_sender) and exists (select 1 from public.audit_log where action = 'email_sender_removed' and target = 'office@v2036e.test') and exists (select 1 from public.audit_log where action = 'email_sender_started' and note = '2 waiting: cancel');
insert into r select 'service functions are closed to signed-in people', not has_function_privilege('authenticated','public.communication_worker_allowed(text)','execute') and not has_function_privilege('authenticated','public.communication_kick()','execute') and not has_function_privilege('authenticated','public.email_sender_result(text)','execute') and not has_function_privilege('anon','public.email_sender_get()','execute');
insert into r select 'a downloaded backup leaves out the password and the key', d like '%access_token_enc%' and d like '%communication_worker_key%' from (select pg_get_functiondef('public.backup_begin()'::regprocedure) d) x;
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.36 regression failures'; end if; end $$;
rollback;
