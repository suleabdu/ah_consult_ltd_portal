-- V20.29: an administrator downloads a complete backup; the weekly reminder (114). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated; create temp table s(k text primary key, v jsonb); grant all on s to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int, method text default 'password', ago int default 0, aal text default 'aal1') returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', aal, 'amr', jsonb_build_array(jsonb_build_object('method', method, 'timestamp', extract(epoch from now())::bigint - ago)))::text, true) from (select '00000000-0000-0000-0000-00000002900' || n u) x $$;
insert into auth.users(id, email, encrypted_password) select ('00000000-0000-0000-0000-00000002900' || n)::uuid, 'u' || n || '@v2029.test', 'HASHED-SECRET' from generate_series(1, 4) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-000000029001','Admin One','u1@v2029.test','administrator','approved'), ('00000000-0000-0000-0000-000000029002','Reg','u2@v2029.test','registrar','approved'), ('00000000-0000-0000-0000-000000029003','Admin Two','u3@v2029.test','administrator','approved');
insert into public.payment_providers(kind, label, mode, enabled, secrets_enc) values ('manual', 'V2029 bank', 'test', false, '{"key":"PROVIDER-SECRET"}');
insert into storage.buckets(id, name) values ('v2029', 'v2029'); insert into storage.objects(bucket_id, name, metadata) values ('v2029', 'a/passport.jpg', '{"size":1234,"mimetype":"image/jpeg"}');
insert into public.courses(code, name, category, fee_ngn) select 'V29-' || n, 'Course ' || n || repeat(' long name', 900), 'Beginner', 1000 from generate_series(1, 260) n;
delete from public.backup_runs; grant select on storage.objects to authenticated; -- as on Supabase

select pg_temp.be(2); set local role authenticated;
insert into r select 'only an administrator can make, collect or schedule a backup', pg_temp.try('select public.backup_begin()') like '42501 Only an administrator%' and pg_temp.try('select public.backup_chunk(gen_random_uuid(),1)') like '42501%' and pg_temp.try('select public.backup_schedule_get()') like '42501%' and pg_temp.try('select public.backup_schedule_set(true,array[''a@b.co''],1,''https://x.test'')') like '42501%';
select pg_temp.be(1, 'password', 1200); insert into r select 'the password must be typed again', pg_temp.try('select public.backup_begin()') like '42501 Enter your password again%';
select pg_temp.be(1, 'otp'); insert into r select 'an email link is not enough', pg_temp.try('select public.backup_begin()') like '42501 Enter your password again%';
insert into r select 'the prepared copy cannot be read directly', pg_temp.try('select * from public.backup_chunks') like '42501%' and pg_temp.try('select * from public.backup_exports') like '42501%';
select pg_temp.be(1); insert into r select 'files stay closed until a backup is started', not public.backup_open() and not exists (select 1 from storage.objects where bucket_id = 'v2029');
reset role; insert into auth.mfa_factors(user_id, status, factor_type) values ('00000000-0000-0000-0000-000000029003', 'verified', 'totp'); set local role authenticated;
select pg_temp.be(3); insert into r select 'someone who turned on two-factor also needs the code', pg_temp.try('select public.backup_begin()') like '42501 Enter the code%';
select pg_temp.be(3, 'password', 0, 'aal2'); insert into r select 'and with the code it works', pg_temp.try('select public.backup_begin()') = 'ok';
select pg_temp.be(1); insert into r select 'two backups do not run at once', pg_temp.try('select public.backup_begin()') like '55006%';
reset role; update public.backup_exports set made_at = now() - interval '2 hours'; set local role authenticated;
insert into s select 'b', public.backup_begin();
insert into r select 'files open while it runs', public.backup_open() and exists (select 1 from storage.objects where bucket_id = 'v2029') and exists (select 1 from s, jsonb_array_elements(v->'files') f where f->>'name' = 'a/passport.jpg' and (f->>'size')::int = 1234 and f->>'type' = 'image/jpeg');
create temp table parts as select c->>'table' tbl, (c->>'rows')::int n, c->>'sha' sha, public.backup_chunk((v->>'id')::uuid, (c->>'n')::int) d from s, jsonb_array_elements(v->'chunks') c;
insert into r select 'every part matches its fingerprint and row count', bool_and(encode(sha256(convert_to(d, 'UTF8')), 'hex') = sha and array_length(string_to_array(d, E'\n'), 1) = n) and count(*) > 30 from parts;
insert into r select 'a large table is split into parts', count(*) > 1 and sum(n) >= 260 from parts where tbl = 'public.courses';
insert into r select 'no password, provider key or sign-up code is in it', not exists (select 1 from parts where d ~ 'HASHED-SECRET|PROVIDER-SECRET|encrypted_password|secrets_enc' or tbl in ('public.access_codes', 'public.communication_worker_key', 'public.backup_chunks'));
insert into r select 'sign-in accounts are in it', exists (select 1 from parts where tbl = 'auth.users' and d like '%u1@v2029.test%');
reset role;
do $$ declare t record; a bigint; b bigint; bad text := ''; begin for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('backup_chunks', 'backup_exports', 'access_codes', 'communication_worker_key', 'audit_log') loop
  execute format('select count(*) from public.%I', t.relname) into a; select coalesce(sum(n), 0) into b from parts where tbl = 'public.' || t.relname; if a <> b then bad := bad || t.relname || ' '; end if; end loop; insert into r values ('every row of every table is in it ' || bad, bad = ''); end $$;
select pg_temp.be(3, 'password', 0, 'aal2'); set local role authenticated;
insert into r select 'another administrator cannot collect it', pg_temp.try(format('select public.backup_chunk(%L,1)', v->>'id')) like '42501%' and pg_temp.try(format('select public.backup_finish(%L,1,10)', v->>'id')) like '42501%' from s;
select pg_temp.be(1); insert into r select 'an impossible result is not recorded', pg_temp.try(format('select public.backup_finish(%L,99999,10)', v->>'id')) like '22023%' from s;
insert into s select 'w', public.backup_schedule_set(true, array[' U1@v2029.test ', 'owner@v2029.test', 'u1@v2029.test'], extract(isodow from now() at time zone 'Africa/Lagos')::int, 'https://site.test');
insert into r select 'the reminder is saved and names who is not an administrator', v->'emails' = '["owner@v2029.test","u1@v2029.test"]' and v->'not_admins' = '["owner@v2029.test"]' and (v->>'due')::boolean from s where k = 'w';
insert into r select 'wrong addresses, days and sites are refused', pg_temp.try('select public.backup_schedule_set(true,array[''nobody''],1,''https://x.test'')') like '22023%' and pg_temp.try('select public.backup_schedule_set(true,array[]::text[],1,''https://x.test'')') like '22023%' and pg_temp.try('select public.backup_schedule_set(true,array[''a@b.co''],8,''https://x.test'')') like '22023%' and pg_temp.try('select public.backup_schedule_set(true,array[''a@b.co''],1,''https://x.test/evil'')') like '22023%';
insert into r select 'Home shows that one is due', (public.system_alerts_list()->>'backup_due')::boolean;
select public.backup_finish((v->>'id')::uuid, 1, 5000) from s where k = 'b';
insert into r select 'finishing closes the files and clears the reminder', not public.backup_open() and not (public.system_alerts_list()->>'backup_due')::boolean and pg_temp.try(format('select public.backup_chunk(%L,1)', v->>'id')) like '42501%' from s where k = 'b';
reset role; insert into r select 'nothing is left behind, and the log names the person', not exists (select 1 from public.backup_chunks) and exists (select 1 from public.backup_runs where source = 'download' and made_by = 'Admin One') and (select count(*) = 1 from public.audit_log where action = 'backup_downloaded' and actor_name = 'Admin One' and target like '%1 files');
create temp table day as select ((now() at time zone 'Africa/Lagos')::date + time '09:00') at time zone 'Africa/Lagos' t;
insert into r select 'the email waits for 8 in the morning', public.backup_hourly(t - interval '2 hours') = 0 from day;
insert into r select 'it is written once to each address', public.backup_hourly(t) = 2 and public.backup_hourly(t + interval '1 hour') = 0 from day;
insert into r select 'next week replaces one that was never sent', public.backup_hourly(t + interval '1 day') = 0 and public.backup_hourly(t + interval '7 days') = 2 and (select count(*) = 2 from public.communication_outbox where metadata->>'source' = 'backup_reminder' and status = 'queued') from day;
insert into r select 'it links to the portal and holds no file', count(*) = 2 and bool_and(metadata->>'action_url' = 'https://site.test/admin-dashboard#backups' and message like '%downloaded on%') from public.communication_outbox where metadata->>'source' = 'backup_reminder' and status = 'queued';
insert into r select 'the chosen day is counted in Nigerian time', public.backup_due_since(1, '2026-12-28 00:30+01') = '2026-12-28 00:00+01' and public.backup_due_since(1, '2026-12-27 23:30+01') = '2026-12-21 00:00+01' and public.backup_due_since(7, '2026-12-28 10:00+01') = '2026-12-27 00:00+01';
insert into r select 'the functions are closed to visitors', not has_function_privilege('anon', f, 'execute') from unnest(array['public.backup_begin()', 'public.backup_chunk(uuid,int)', 'public.backup_finish(uuid,int,bigint)', 'public.backup_schedule_get()', 'public.backup_open()']) f;
insert into r select 'nobody signed in can run the timer', not has_function_privilege('authenticated', 'public.backup_hourly(timestamptz)', 'execute');
update public.backup_runs set made_at = now() - interval '5 days'; select public.system_alert_scan(); insert into r select 'a week between backups is normal with the reminder on', not exists (select 1 from public.system_alerts where key = 'backup_missing' and resolved_at is null);
update public.backup_schedule set enabled = false; select public.system_alert_scan(); insert into r select 'and is reported without it', exists (select 1 from public.system_alerts where key = 'backup_missing' and resolved_at is null and detail like '%Download backup%');
select distinct case when ok then 'PASS ' else 'FAIL ' end || name from r order by 1;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.29 regression failures'; end if; end $$;
rollback;
