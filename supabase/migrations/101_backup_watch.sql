-- V20.11: System health knows when the last database backup was made and warns when backups stop. The backup itself is
-- made on the owner's computer by scripts/live-backup.mjs, which reports each finished one here. No contents or
-- locations are stored.
create table if not exists public.backup_runs (
  id bigserial primary key, made_at timestamptz not null default now(), tables int not null check (tables > 0), files int not null check (files >= 0),
  bytes bigint not null check (bytes > 0), tested boolean not null default false);
create index if not exists backup_runs_time_idx on public.backup_runs(made_at desc);
alter table public.backup_runs enable row level security;
revoke all on public.backup_runs from public, anon, authenticated;
revoke all on sequence public.backup_runs_id_seq from public, anon, authenticated;

create or replace function public.backup_recorded(p_tables int, p_files int, p_bytes bigint, p_tested boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.backup_runs(tables, files, bytes, tested) values (p_tables, p_files, p_bytes, coalesce(p_tested, false));
  delete from public.backup_runs where made_at < now() - interval '2 years';
  update public.system_alerts set resolved_at = now() where key = 'backup_missing' and resolved_at is null;
end $$;
revoke all on function public.backup_recorded(int, int, bigint, boolean) from public, anon, authenticated, service_role;

create or replace function public.system_alert_scan()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare n bigint; m bigint; oldest timestamptz; found text[] := '{}'; who text;
  put constant text := 'insert into public.system_alerts(key, severity, title, detail) values ($1, $2, $3, $4)
    on conflict (key) do update set severity = excluded.severity, title = excluded.title, detail = excluded.detail, last_seen = now(),
      first_seen = case when system_alerts.resolved_at is null then system_alerts.first_seen else now() end,
      seen_by = case when system_alerts.resolved_at is null then system_alerts.seen_by end, seen_name = case when system_alerts.resolved_at is null then system_alerts.seen_name end,
      seen_at = case when system_alerts.resolved_at is null then system_alerts.seen_at end, resolved_at = null';
begin
  -- Money: a payment is recorded but the application did not move on.
  select count(distinct a.id) into n from public.payments p join public.applications a on a.id = p.application_id
   where a.status in ('draft','pending_payment','expired') and p.paid_at < now() - interval '15 minutes';
  if n > 0 then found := found || 'payment_not_applied'::text;
    execute put using 'payment_not_applied', 'urgent', 'Payment received but the application did not move on', n || ' application(s) have a recorded payment but still show as unpaid. Open Payments and verify them.'; end if;

  select count(*) into n from public.payment_attempts where status = 'failed' and updated_at > now() - interval '1 hour';
  if n >= 3 then found := found || 'payments_failing'::text;
    execute put using 'payments_failing', 'urgent', 'Payments are failing', n || ' payment attempts failed in the last hour. Check Payment methods and the provider''s own dashboard.'; end if;

  select count(*) into n from public.applications where status = 'pending_payment' and payment_claimed_at < now() - interval '2 days' and coalesce(payment_review, 'pending') = 'pending';
  if n > 0 then found := found || 'payment_claims_waiting'::text;
    execute put using 'payment_claims_waiting', 'warning', 'Applicants are waiting for a payment check', n || ' applicant(s) said they had paid more than 2 days ago and have not been checked. Open Payments.'; end if;

  -- Server functions that crashed.
  select count(*), count(*) filter (where created_at > now() - interval '1 hour') into n, m from public.function_errors where created_at > now() - interval '24 hours';
  if n > 0 then found := found || 'function_errors'::text;
    select string_agg(x.source || ' (' || x.c || ')', ', ') into who from (select source, count(*) c from public.function_errors where created_at > now() - interval '24 hours' group by source order by 2 desc, 1 limit 4) x;
    execute put using 'function_errors', case when m >= 5 then 'urgent' else 'warning' end, 'Server errors', n || ' request(s) failed in the last 24 hours: ' || who || '.'; end if;

  -- Messages.
  select count(*), min(created_at) into n, oldest from public.communication_outbox where status in ('queued','processing') and created_at < now() - interval '1 day' and coalesce(next_attempt_at, now()) <= now();
  if n > 0 then found := found || 'messages_waiting'::text;
    execute put using 'messages_waiting', 'warning', 'Messages are not being sent', n || ' message(s) have waited more than a day, the oldest since ' || to_char(oldest, 'FMDD Mon YYYY') || '. The message sender is not set up or has stopped.'; end if;
  select count(*) into n from public.communication_outbox where status = 'failed' and coalesce(last_attempt_at, created_at) > now() - interval '24 hours';
  if n > 0 then found := found || 'messages_failed'::text;
    execute put using 'messages_failed', 'warning', 'Some messages could not be delivered', n || ' message(s) failed in the last 24 hours. Open Communications.'; end if;

  select count(*) into n from public.document_jobs where status = 'failed' and requested_at > now() - interval '7 days';
  if n > 0 then found := found || 'documents_failed'::text;
    execute put using 'documents_failed', 'warning', 'Some student documents could not be made', n || ' document(s) failed in the last 7 days. Open Student documents.'; end if;

  -- Scheduled jobs. The history table belongs to pg_cron, so a database without it is simply skipped.
  begin
    execute 'select count(*), string_agg(distinct j.jobname, '', '') from cron.job_run_details d join cron.job j on j.jobid = d.jobid where d.status = ''failed'' and d.start_time > now() - interval ''1 hour''' into n, who;
    if n > 0 then found := found || 'jobs_failing'::text;
      execute put using 'jobs_failing', 'urgent', 'A scheduled job is failing', n || ' run(s) failed in the last hour: ' || coalesce(who, 'unknown job') || '.'; end if;
  exception when undefined_table or undefined_column or insufficient_privilege or invalid_schema_name then null; end;

  if not exists (select 1 from public.intakes where is_active and closes_at > now()) then found := found || 'no_open_intake'::text;
    execute put using 'no_open_intake', 'warning', 'Nobody can apply', 'There is no open or upcoming start date, so the application form is closed. Create one in Start dates (intakes).'; end if;

  -- Backups: each finished backup reports itself (scripts/live-backup.mjs).
  select max(made_at) into oldest from public.backup_runs;
  if oldest is null or oldest < now() - interval '3 days' then found := found || 'backup_missing'::text;
    execute put using 'backup_missing', case when oldest < now() - interval '7 days' then 'urgent' else 'warning' end, 'The database has no recent backup',
      case when oldest is null then 'No backup has ever been recorded.' else 'The last backup was made on ' || to_char(oldest, 'FMDD Mon YYYY') || '.' end || ' Turn on the computer that makes the daily backup and check its backup log.'; end if;

  update public.system_alerts set resolved_at = now() where resolved_at is null and not (key = any (found));
  delete from public.system_alerts where resolved_at < now() - interval '90 days';
  delete from public.function_errors where created_at < now() - interval '30 days';
  update public.system_monitor set last_scan = now() where id;
end $$;
revoke all on function public.system_alert_scan() from public, anon, authenticated;

create or replace function public.system_alerts_list()
returns jsonb language plpgsql security definer stable set search_path = public, pg_temp as $$
begin
  if not (public.is_admin() or public.can_read('governance_health')) then raise exception using errcode = '42501', message = 'System health access required'; end if;
  return jsonb_build_object('last_scan', (select last_scan from public.system_monitor),
    'last_backup', (select jsonb_build_object('made_at', made_at, 'files', files, 'bytes', bytes, 'tested_at', (select max(made_at) from public.backup_runs where tested)) from public.backup_runs order by made_at desc limit 1),
    'open', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'severity', severity, 'title', title, 'detail', detail, 'first_seen', first_seen, 'seen_name', seen_name, 'seen_at', seen_at)
      order by (severity = 'urgent') desc, first_seen desc) from public.system_alerts where resolved_at is null), '[]'::jsonb),
    'resolved', coalesce((select jsonb_agg(to_jsonb(x)) from (select title, first_seen, resolved_at from public.system_alerts where resolved_at is not null order by resolved_at desc limit 10) x), '[]'::jsonb));
end $$;
revoke all on function public.system_alerts_list() from public, anon;
grant execute on function public.system_alerts_list() to authenticated;
