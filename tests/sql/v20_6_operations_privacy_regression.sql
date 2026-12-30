-- V20.6: Google Sheet copy removed (095), failure alerts (096), own-data download (097), record-keeping rules (098).
-- Runs after every migration (scripts/test-sql.sh), inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create temp table s(k text primary key, v jsonb); grant all on s to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(u text, extra jsonb default '{}') returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', (jsonb_build_object('sub', u, 'role', 'authenticated') || extra)::text, true) $$;
create function pg_temp.fresh(m int) returns jsonb language sql as $$ select jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch from now() - make_interval(mins => m))::bigint))) $$;

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000006a1','admin@v206.test'),('00000000-0000-0000-0000-0000000006a2','ada@v206.test'),('00000000-0000-0000-0000-0000000006a3','other@v206.test'),('00000000-0000-0000-0000-0000000006a4','fin@v206.test');
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-0000000006a1','Admin Six','admin@v206.test','administrator','approved'),('00000000-0000-0000-0000-0000000006a4','Fin Six','fin@v206.test','finance','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V206-A','Revit','V206',1000);
update public.intakes set is_active = false;
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values ('00000000-0000-0000-0000-0000000006b1','V206',2032,1,now() - interval '3 days',now() - interval '1 day',true);
insert into public.applications(id, user_id, intake_id, status, form_data, passport_path, extra_answers, created_at) values
 ('00000000-0000-0000-0000-0000000006c1','00000000-0000-0000-0000-0000000006a2','00000000-0000-0000-0000-0000000006b1','pending_payment','{"surname":"Lovelace","dob":"2000-01-01"}','ada/p.jpg','[{"id":"q_a","label":"Laptop?","type":"yesno","value":"Yes"}]',now()),
 ('00000000-0000-0000-0000-0000000006c2','00000000-0000-0000-0000-0000000006a3','00000000-0000-0000-0000-0000000006b1','expired','{"surname":"Secret"}','other/p.jpg','[]',now() - interval '20 months');
insert into public.application_courses(application_id, course_code, fee_ngn) values ('00000000-0000-0000-0000-0000000006c1','V206-A',1000);

-- Google Sheet copy
insert into r select 'the Google Sheet queue and its functions are gone', to_regclass('public.sheet_outbox') is null and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'sheet_outbox|sheet_job');
insert into r select 'new pages can be hidden from a role', pg_temp.try($q$insert into public.role_dashboard_hidden_tabs(role, tab) values ('registrar','admin.appQuestions')$q$) = 'ok' and pg_temp.try($q$insert into public.role_dashboard_hidden_tabs(role, tab) values ('registrar','admin.sync')$q$) like '23514%';

-- Alerts
insert into public.payments(application_id, reference, expected_ngn, paid_ngn, paid_at) values ('00000000-0000-0000-0000-0000000006c1','V206-REF',1000,1000,now() - interval '1 hour');
insert into public.communication_outbox(channel, recipient, message, status, created_at) values ('email','private@v206.test','secret text','queued',now() - interval '3 days');
set local role service_role; select public.log_function_error('payment-webhook','abc','TypeError'); reset role;
select public.system_alert_scan();
insert into r select 'a stuck payment is urgent', exists (select 1 from public.system_alerts where key = 'payment_not_applied' and severity = 'urgent' and resolved_at is null);
insert into r select 'waiting messages, server errors and no open intake are reported', (select count(*) from public.system_alerts where resolved_at is null and key in ('messages_waiting','function_errors','no_open_intake')) = 3;
insert into r select 'alerts carry no personal data', not exists (select 1 from public.system_alerts where detail ~* 'private@|secret|lovelace');
set local role anon; insert into r select 'the outside watch hears yes or no only', public.system_watch_status() = '{"attention": true, "checks_running": true}'::jsonb;
insert into r select 'visitors cannot read alerts or errors', pg_temp.try('select public.system_alerts_list()') like '42501%' and pg_temp.try('select * from public.system_alerts') like '42501%' and pg_temp.try('select public.system_alert_scan()') like '42501%' and pg_temp.try($q$select public.log_function_error('x')$q$) like '42501%'; reset role;
select pg_temp.be('00000000-0000-0000-0000-0000000006a2'); set local role authenticated;
insert into r select 'an applicant cannot read or answer alerts', pg_temp.try('select public.system_alerts_list()') like '42501%' and pg_temp.try($q$select public.system_alert_seen('payment_not_applied')$q$) like '42501%'; reset role;
select pg_temp.be('00000000-0000-0000-0000-0000000006a1'); set local role authenticated;
insert into r select 'an administrator sees urgent alerts first', public.system_alerts_list()->'open'->0->>'severity' = 'urgent';
insert into r select 'marking an alert as seen works once', public.system_alert_seen('payment_not_applied') and not public.system_alert_seen('payment_not_applied'); reset role;
insert into r select 'a seen alert stops the outside watch', (public.system_watch_status()->>'attention')::boolean = false;
select public.system_alert_scan();
insert into r select 'a seen alert stays seen while the problem lasts', (select seen_name from public.system_alerts where key = 'payment_not_applied') = 'Admin Six';
update public.applications set status = 'submitted' where id = '00000000-0000-0000-0000-0000000006c1'; select public.system_alert_scan();
insert into r select 'an alert closes when the problem is gone', (select resolved_at is not null from public.system_alerts where key = 'payment_not_applied');
update public.applications set status = 'pending_payment' where id = '00000000-0000-0000-0000-0000000006c1'; select public.system_alert_scan();
insert into r select 'and opens again as new', (select resolved_at is null and seen_at is null from public.system_alerts where key = 'payment_not_applied');

-- Own data
select pg_temp.be('00000000-0000-0000-0000-0000000006a2'); set local role authenticated;
insert into r select 'without a recent password the download is refused', pg_temp.try('select public.my_data_export()') like '42501 Enter your password%'; reset role;
select pg_temp.be('00000000-0000-0000-0000-0000000006a2', pg_temp.fresh(11)); set local role authenticated;
insert into r select 'an old password entry is refused', pg_temp.try('select public.my_data_export()') like '42501 Enter your password%'; reset role;
select pg_temp.be('00000000-0000-0000-0000-0000000006a2', pg_temp.fresh(1)); set local role authenticated;
insert into s select 'mine', public.my_data_export(); reset role;
insert into r select 'the download holds the person''s own application, answers, course and payment', v->'applications'->0->'details'->>'surname' = 'Lovelace' and v->'applications'->0->'other_answers'->0->>'answer' = 'Yes' and v->'applications'->0->'courses'->0->>'course' = 'Revit' and v->'payments'->0->>'reference' = 'V206-REF' from s where k = 'mine';
insert into r select 'and nobody else''s', jsonb_array_length(v->'applications') = 1 and v::text !~* 'secret|other/p|v206.test.*other@' from s where k = 'mine';
insert into r select 'private system details are left out', v::text !~* 'passport_path|p\.jpg|raw_event|ip_hash|reviewed_by|idempotency' from s where k = 'mine';
insert into r select 'the download is in the activity log', exists (select 1 from public.audit_log where action = 'my_data.downloaded' and actor = '00000000-0000-0000-0000-0000000006a2');
set local role anon; insert into r select 'visitors cannot download anything', pg_temp.try('select public.my_data_export()') like '42501%'; reset role;

-- Record keeping
insert into r select 'every rule starts switched off, except the one for people not admitted (V20.35)', (select array_agg(key) from public.retention_rules where enabled) = array['not_admitted'];
update public.retention_rules set enabled = false;
select public.retention_run();
insert into r select 'nothing is cleared while rules are off', exists (select 1 from public.applications where id = '00000000-0000-0000-0000-0000000006c2');
select pg_temp.be('00000000-0000-0000-0000-0000000006a4'); set local role authenticated;
insert into r select 'other staff cannot see or change the rules', pg_temp.try('select public.retention_overview()') like '42501%' and pg_temp.try($q$select public.retention_save('messages',12,true)$q$) like '42501%' and pg_temp.try($q$select public.retention_apply('messages',12,true)$q$) like '42501%' and pg_temp.try('select public.retention_run()') like '42501%'; reset role;
select pg_temp.be('00000000-0000-0000-0000-0000000006a1'); set local role authenticated;
insert into r select 'the count shows what a period would clear', public.retention_count('not_admitted',12) = 1 and public.retention_count('not_admitted',365) = 1;
insert into r select 'too short a period is refused', pg_temp.try($q$select public.retention_save('messages',2,true)$q$) like '22023%';
select public.retention_save('not_admitted',12,true); reset role;
insert into public.payments(application_id, reference, expected_ngn, paid_ngn) values ('00000000-0000-0000-0000-0000000006c2','V206-OLD',1000,1000); select public.retention_run();
insert into r select 'an application with any payment is kept', exists (select 1 from public.applications where id = '00000000-0000-0000-0000-0000000006c2');
delete from public.payments where reference = 'V206-OLD'; select public.retention_run();
insert into r select 'an old unpaid application is cleared, with a register entry and its photo queued', not exists (select 1 from public.applications where id = '00000000-0000-0000-0000-0000000006c2') and exists (select 1 from public.application_erasure_register where application_id = '00000000-0000-0000-0000-0000000006c2') and exists (select 1 from public.file_cleanup_queue where path = 'other/p.jpg');
insert into r select 'the current application is untouched and the run is logged', exists (select 1 from public.applications where id = '00000000-0000-0000-0000-0000000006c1') and exists (select 1 from public.audit_log where action = 'retention.applied' and target = 'not_admitted');

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.6 regression failures'; end if; end $$;
rollback;
