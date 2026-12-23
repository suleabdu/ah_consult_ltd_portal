-- V20.6: failure alerts. Every five minutes the database looks for things that have stopped working and keeps one
-- open alert for each. Alerts close by themselves when the problem is gone. No message text, names or keys are stored.
create table if not exists public.function_errors (
  id bigserial primary key, source text not null check (length(source) <= 80), ref text check (length(ref) <= 40),
  kind text check (length(kind) <= 80), created_at timestamptz not null default now());
create index if not exists function_errors_time_idx on public.function_errors(created_at);
create table if not exists public.system_alerts (
  key text primary key, severity text not null check (severity in ('urgent','warning')), title text not null, detail text not null default '',
  first_seen timestamptz not null default now(), last_seen timestamptz not null default now(), resolved_at timestamptz,
  seen_by uuid references public.staff(id) on delete set null, seen_name text, seen_at timestamptz);
create table if not exists public.system_monitor (id boolean primary key default true check (id), last_scan timestamptz);
insert into public.system_monitor(id) values (true) on conflict do nothing;
alter table public.function_errors enable row level security;
alter table public.system_alerts enable row level security;
alter table public.system_monitor enable row level security;
revoke all on public.function_errors, public.system_alerts, public.system_monitor from public, anon, authenticated;
revoke all on sequence public.function_errors_id_seq from public, anon, authenticated;

-- Called by the server functions when a request crashes. Capped, so a storm of errors cannot fill the table.
create or replace function public.log_function_error(p_source text, p_ref text default null, p_kind text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select count(*) from public.function_errors where created_at > now() - interval '1 hour') >= 500 then return; end if;
  insert into public.function_errors(source, ref, kind) values (left(coalesce(nullif(trim(p_source), ''), 'unknown'), 80), left(p_ref, 40), left(p_kind, 80));
end $$;
revoke all on function public.log_function_error(text, text, text) from public, anon, authenticated;
grant execute on function public.log_function_error(text, text, text) to service_role;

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
    'open', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'severity', severity, 'title', title, 'detail', detail, 'first_seen', first_seen, 'seen_name', seen_name, 'seen_at', seen_at)
      order by (severity = 'urgent') desc, first_seen desc) from public.system_alerts where resolved_at is null), '[]'::jsonb),
    'resolved', coalesce((select jsonb_agg(to_jsonb(x)) from (select title, first_seen, resolved_at from public.system_alerts where resolved_at is not null order by resolved_at desc limit 10) x), '[]'::jsonb));
end $$;
revoke all on function public.system_alerts_list() from public, anon;
grant execute on function public.system_alerts_list() to authenticated;

create or replace function public.system_alert_seen(p_key text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; what text;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  select full_name into who from public.staff where id = auth.uid();
  update public.system_alerts set seen_by = auth.uid(), seen_name = coalesce(who, 'Administrator'), seen_at = now() where key = p_key and resolved_at is null and seen_at is null returning title into what;
  if what is null then return false; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Administrator'), 'system_alert.seen', what, 'Someone is looking into this alert');
  return true;
end $$;
revoke all on function public.system_alert_seen(text) from public, anon;
grant execute on function public.system_alert_seen(text) to authenticated;

-- For the outside watch (GitHub): only yes or no, never what is wrong.
create or replace function public.system_watch_status()
returns jsonb language sql security definer stable set search_path = public, pg_temp as $$
  select jsonb_build_object('checks_running', coalesce((select last_scan > now() - interval '30 minutes' from public.system_monitor), false),
    'attention', exists (select 1 from public.system_alerts where resolved_at is null and seen_at is null and severity = 'urgent'));
$$;
revoke all on function public.system_watch_status() from public;
grant execute on function public.system_watch_status() to anon, authenticated;

do $$ begin perform cron.schedule('system-alert-scan', '*/5 * * * *', 'select public.system_alert_scan()');
exception when others then raise notice 'pg_cron is not available; alerts are not checked automatically.'; end $$;
