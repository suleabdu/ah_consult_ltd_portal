-- V20.6: record-keeping rules. Every rule starts switched OFF; nothing is deleted until an administrator chooses a period and
-- switches the rule on. Admitted students, payments, results, issued documents and the activity log are never touched.
create table if not exists public.retention_rules (
  key text primary key check (key in ('messages','notifications','whatsapp','exam_devices','unpaid_applications')),
  months int not null check (months between 3 and 120), enabled boolean not null default false,
  updated_at timestamptz not null default now(), updated_by_name text, last_run timestamptz, last_removed bigint not null default 0);
insert into public.retention_rules(key, months) values ('messages',12),('notifications',24),('whatsapp',12),('exam_devices',12),('unpaid_applications',12) on conflict do nothing;
-- Passport photos live in file storage, which the database cannot delete from. They wait here for the server function.
create table if not exists public.file_cleanup_queue (id bigserial primary key, bucket text not null check (bucket in ('passports')), path text not null, created_at timestamptz not null default now(), unique (bucket, path));
alter table public.retention_rules enable row level security;
alter table public.file_cleanup_queue enable row level security;
revoke all on public.retention_rules, public.file_cleanup_queue from public, anon, authenticated;
revoke all on sequence public.file_cleanup_queue_id_seq from public, anon, authenticated;
grant select, delete on public.file_cleanup_queue to service_role;

-- One place decides which unpaid applications qualify, for the count and for the deletion.
create or replace function public.retention_old_unpaid(p_before timestamptz)
returns setof uuid language sql security definer stable set search_path = public, pg_temp as $$
  select a.id from public.applications a
  where a.status = 'expired' and a.created_at < p_before and coalesce(a.admission_decision, '') <> 'approved' and a.student_id is null and a.paid_at is null and a.payment_claimed_at is null
    and not exists (select 1 from public.payments x where x.application_id = a.id)
    and not exists (select 1 from public.student_documents x where x.application_id = a.id)
    and not exists (select 1 from public.document_issuance_reviews x where x.application_id = a.id)
    and not exists (select 1 from public.student_portal_transitions x where x.application_id = a.id)
    and not exists (select 1 from public.manual_import_rows x where x.application_id = a.id)
    and not exists (select 1 from public.manual_registration_sources x where x.application_id = a.id)
    and not exists (select 1 from public.exam_results x where x.application_id = a.id)
    and not exists (select 1 from public.portal_exam_candidates x where x.application_id = a.id);
$$;
revoke all on function public.retention_old_unpaid(timestamptz) from public, anon, authenticated;

-- With p_delete false it only counts.
create or replace function public.retention_apply(p_key text, p_months int, p_delete boolean)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare before timestamptz := now() - make_interval(months => p_months); n bigint := 0; ids uuid[];
begin
  if p_months is null or p_months not between 3 and 120 then raise exception using errcode = '22023', message = 'Choose between 3 and 120 months.'; end if;
  if p_key = 'messages' then
    if p_delete then delete from public.communication_outbox where status in ('sent','failed','cancelled') and created_at < before; get diagnostics n = row_count;
    else select count(*) into n from public.communication_outbox where status in ('sent','failed','cancelled') and created_at < before; end if;
  elsif p_key = 'notifications' then
    if p_delete then delete from public.student_notifications where read_at is not null and created_at < before; get diagnostics n = row_count;
    else select count(*) into n from public.student_notifications where read_at is not null and created_at < before; end if;
  elsif p_key = 'whatsapp' then
    if p_delete then delete from public.whatsapp_messages where created_at < before; get diagnostics n = row_count;
    else select count(*) into n from public.whatsapp_messages where created_at < before; end if;
  elsif p_key = 'exam_devices' then
    if p_delete then update public.portal_exam_attempts set ip_hash = null, user_agent = null, device_check = '{}'::jsonb
        where submitted_at < before and (ip_hash is not null or user_agent is not null); get diagnostics n = row_count;
    else select count(*) into n from public.portal_exam_attempts where submitted_at < before and (ip_hash is not null or user_agent is not null); end if;
  elsif p_key = 'unpaid_applications' then
    select coalesce(array_agg(x), '{}') into ids from (select x from public.retention_old_unpaid(before) x limit 500) q; n := cardinality(ids);
    if p_delete and n > 0 then
      insert into public.file_cleanup_queue(bucket, path) select 'passports', passport_path from public.applications where id = any (ids) and passport_path is not null and passport_path <> '' on conflict do nothing;
      insert into public.application_erasure_register(application_id, reference, previous_decision, actor, reason, detached_payments, amount_paid_ngn)
        select id, coalesce(nullif(pay_reference, ''), upper(left(id::text, 8))), admission_decision, null, 'Record-keeping rule: unpaid application older than ' || p_months || ' months', 0, 0 from public.applications where id = any (ids) on conflict (application_id) do nothing;
      delete from public.applications where id = any (ids);
    end if;
  else raise exception using errcode = '22023', message = 'Unknown record-keeping rule.'; end if;
  return n;
end $$;
revoke all on function public.retention_apply(text, int, boolean) from public, anon, authenticated;

create or replace function public.retention_run()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x public.retention_rules%rowtype; n bigint;
begin
  for x in select * from public.retention_rules where enabled order by key loop
    n := public.retention_apply(x.key, x.months, true);
    update public.retention_rules set last_run = now(), last_removed = n where key = x.key;
    if n > 0 then insert into public.audit_log(actor, actor_name, action, target, note) values (null, 'Record-keeping rule', 'retention.applied', x.key, n || ' old record(s) cleared, older than ' || x.months || ' months'); end if;
  end loop;
end $$;
revoke all on function public.retention_run() from public, anon, authenticated;

create or replace function public.retention_overview()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  return jsonb_build_object('rules', (select jsonb_agg(jsonb_build_object('key', key, 'months', months, 'enabled', enabled, 'updated_at', updated_at, 'updated_by_name', updated_by_name, 'last_run', last_run, 'last_removed', last_removed,
      'would_remove', public.retention_apply(key, months, false)) order by key) from public.retention_rules), 'photos_waiting', (select count(*) from public.file_cleanup_queue));
end $$;
revoke all on function public.retention_overview() from public, anon;
grant execute on function public.retention_overview() to authenticated;

-- How many records a period would clear, before it is saved.
create or replace function public.retention_count(p_key text, p_months int)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  return public.retention_apply(p_key, p_months, false);
end $$;
revoke all on function public.retention_count(text, int) from public, anon;
grant execute on function public.retention_count(text, int) to authenticated;

create or replace function public.retention_save(p_key text, p_months int, p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare who text;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  if p_months is null or p_months not between 3 and 120 or p_enabled is null then raise exception using errcode = '22023', message = 'Choose between 3 and 120 months.'; end if;
  select full_name into who from public.staff where id = auth.uid();
  update public.retention_rules set months = p_months, enabled = p_enabled, updated_at = now(), updated_by_name = coalesce(who, 'Administrator') where key = p_key;
  if not found then raise exception using errcode = '22023', message = 'Unknown record-keeping rule.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Administrator'), 'retention.changed', p_key, case when p_enabled then 'Switched on: clear after ' || p_months || ' months' else 'Switched off' end);
end $$;
revoke all on function public.retention_save(text, int, boolean) from public, anon;
grant execute on function public.retention_save(text, int, boolean) to authenticated;

do $$ begin perform cron.schedule('retention-run', '20 1 * * *', 'select public.retention_run()');
exception when others then raise notice 'pg_cron is not available; record-keeping rules do not run by themselves.'; end $$;
