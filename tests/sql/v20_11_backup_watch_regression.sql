-- V20.11: the backup warning (101). Inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon, service_role;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.sev() returns text language sql as $$ select severity from public.system_alerts where key = 'backup_missing' and resolved_at is null $$;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000001101','admin@v2011.test') on conflict do nothing;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-000000001101','Backup Admin','admin@v2011.test','administrator','approved') on conflict (id) do update set role = excluded.role, status = excluded.status;
delete from public.backup_runs; select public.system_alert_scan();
insert into r select 'a system that was never backed up says so', pg_temp.sev() = 'warning';
select public.backup_recorded(80, 17, 1000, true);
insert into r select 'a finished backup closes the warning at once', pg_temp.sev() is null;
select public.system_alert_scan(); insert into r select 'and it stays closed', pg_temp.sev() is null;
update public.backup_runs set made_at = now() - interval '4 days'; select public.system_alert_scan();
insert into r select 'four days without a backup is a warning', pg_temp.sev() = 'warning';
update public.backup_runs set made_at = now() - interval '8 days'; select public.system_alert_scan();
insert into r select 'eight days is urgent, so the owner is emailed', pg_temp.sev() = 'urgent' and (public.system_watch_status()->>'attention')::boolean;
select pg_temp.be('00000000-0000-0000-0000-000000001101'); set local role authenticated;
insert into r select 'administrators see when the last backup was made and tested', (x->>'made_at') is not null and (x->>'tested_at') is not null and (x->>'files')::int = 17 from (select public.system_alerts_list()->'last_backup' x) q;
insert into r select 'nobody can report a backup from the website', pg_temp.try('select public.backup_recorded(1,1,1)') like '42501%' and pg_temp.try('select * from public.backup_runs') like '42501%'; reset role;
set local role service_role; insert into r select 'nor can the server functions', pg_temp.try('select public.backup_recorded(1,1,1)') like '42501%'; reset role;
set local role anon; insert into r select 'visitors see nothing about backups', pg_temp.try('select public.system_alerts_list()') like '42501%'; reset role;
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok, name;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.11 regression failures'; end if; end $$;
rollback;
