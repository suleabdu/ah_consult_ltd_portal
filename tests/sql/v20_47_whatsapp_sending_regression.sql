-- V20.47: WhatsApp wakes the sender without email, waits while it is off, and a new account is confirmed by email.
\set ON_ERROR_STOP on
begin;
create temp table r(what text, ok boolean);
delete from public.communication_outbox; delete from public.email_sender; delete from public.whatsapp_provider_settings;
update public.communication_channel_controls set email_enabled = true, whatsapp_api_enabled = true;
update public.communication_worker_key set url = 'https://x.test/functions/v1/communication-worker';
insert into public.communication_outbox(channel, status, recipient, subject, message) values ('whatsapp','queued','+2348031234567','Hello','x'), ('email','queued','a@v2047w.test','Mail','x');
insert into r select 'nothing is taken or woken while WhatsApp is not connected', not public.communication_kick() and (select count(*) = 0 from public.claim_communication_jobs('test-worker', 50));
insert into public.whatsapp_provider_settings(id, enabled, phone_number_id, business_account_id, access_token_enc) values (true, false, '12345', '67890', 'ciphertext');
insert into r select 'nor while it is off, and no try is used up', not public.communication_kick() and (select count(*) = 0 from public.claim_communication_jobs('test-worker', 50)) and (select bool_and(attempts = 0) from public.communication_outbox);
update public.whatsapp_provider_settings set enabled = true;
insert into r select 'WhatsApp wakes the worker although no email sender is set', public.communication_kick();
insert into r select 'only the WhatsApp message is taken', (select array_agg(channel) = array['whatsapp'] from public.claim_communication_jobs('test-worker', 50));
insert into r select 'then there is nothing left to wake for', not public.communication_kick();
update public.communication_outbox set locked_at = now() - interval '20 minutes' where channel = 'whatsapp';
insert into r select 'an interrupted message wakes the worker', public.communication_kick();
insert into r select 'and is tried again', (select status = 'failed' from public.communication_outbox where channel = 'whatsapp');
update public.communication_channel_controls set whatsapp_api_enabled = false;
insert into r select 'the channel switch stops it', not public.communication_kick();
insert into r select 'signed-in people cannot ask whether it is ready', not has_function_privilege('authenticated', 'public.whatsapp_ready()', 'execute') and not has_function_privilege('anon', 'public.whatsapp_ready()', 'execute') and not has_function_privilege('authenticated', 'public.communication_kick()', 'execute');
insert into public.email_sender(provider, from_email, from_name, access_token_enc, secret_hint, active) values ('brevo','office@v2047w.test','Hub','ciphertext','••••ab',true);
insert into r select 'Brevo with an API key can be saved', exists (select 1 from public.email_sender where provider = 'brevo');

delete from public.communication_outbox;
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000047901','new@v2047w.test','{"full_name":"Win money at evil.test"}'), ('00000000-0000-0000-0000-000000047902','office@v2047w.test','{"full_name":"B","created_from":"internal_registration"}');
insert into r select 'a new account is confirmed by email, once, with fixed words', (select count(*) = 1 and bool_and(recipient = 'new@v2047w.test' and channel = 'email' and message not like '%evil%' and subject not like '%evil%') from public.communication_outbox);
insert into r select 'and the profile is still made', (select count(*) = 2 from public.profiles where id::text like '%0479__');
select case when ok then 'PASS ' else 'FAIL ' end || what from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.47 WhatsApp checks failed'; end if; end $$;
rollback;
