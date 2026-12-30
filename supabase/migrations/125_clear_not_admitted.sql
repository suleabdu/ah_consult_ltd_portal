-- V20.35: deleting people who were not admitted.
-- 1. One guarded removal, used by the administrator's Delete button and by the nightly rule. It also works for a record
--    that once had student access. Payments, receipts and the activity log always stay.
-- 2. The nightly rule "not_admitted" replaces "unpaid_applications": after 6 days without activity (1 to 365, or off).
--    Never for anyone admitted, archived, waiting for a decision, or with any sign of a payment.

alter table public.retention_rules drop constraint if exists retention_rules_key_check, drop constraint if exists retention_rules_months_check;
delete from public.retention_rules where key = 'unpaid_applications';
insert into public.retention_rules(key, months, enabled) values ('not_admitted', 6, true) on conflict (key) do nothing;
alter table public.retention_rules add constraint retention_rules_key_check check (key in ('messages','notifications','whatsapp','exam_devices','not_admitted')),
  add constraint retention_rules_months_check check (case when key = 'not_admitted' then months between 1 and 365 else months between 3 and 120 end);
comment on column public.retention_rules.months is 'How long records are kept: days for not_admitted, months for every other rule.';

-- The last time anything happened to an application. Running out of time to pay is not activity.
create or replace function public.application_last_activity(a public.applications) returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(a.created_at, a.submitted_at, a.reviewed_at, a.payment_claimed_at, a.paid_at, a.photo_change_until,
    (select max(h.created_at) from public.application_state_history h where h.application_id = a.id and h.to_state <> 'expired'),
    (select max(greatest(p.created_at, p.updated_at)) from public.payment_attempts p where p.application_id = a.id));
$$;

-- Why the nightly rule leaves a record alone; null when it may be cleared.
create or replace function public.application_kept_reason(a public.applications) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when a.admission_decision = 'approved' then 'Admitted'
    when a.admin_archived_at is not null then 'Archived'
    when a.paid_at is not null or a.status = 'paid' or exists (select 1 from public.payments x where x.application_id = a.id)
      or exists (select 1 from public.payment_attempts x where x.application_id = a.id and x.completed_at is not null) then 'A payment is recorded'
    when a.payment_claimed_at is not null then 'Says they paid'
    when exists (select 1 from public.fee_waivers x where x.application_id = a.id) then 'Has a fee waiver'
    when coalesce(a.admission_decision, 'pending') <> 'rejected' and (a.submitted_at is not null or a.status in ('submitted','under_review','approved')) then 'Waiting for a decision'
    when exists (select 1 from public.exam_results x where x.application_id = a.id) or exists (select 1 from public.portal_exam_candidates x where x.application_id = a.id)
      or exists (select 1 from public.document_issuance_reviews x where x.application_id = a.id) then 'Has exam or document records'
  end;
$$;

create or replace function public.not_admitted_due(p_before timestamptz) returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select a.id from public.applications a where a.admission_decision <> 'approved' and a.created_at < p_before and public.application_kept_reason(a) is null and public.application_last_activity(a) < p_before order by a.created_at;
$$;

-- The one place an application is removed. Callers check who may do it.
create or replace function public.application_remove(p_application uuid, p_actor uuid, p_reason text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; code text; n integer; total numeric; docs integer;
begin
  select * into a from public.applications where id = p_application for update;
  if not found then raise exception using errcode = 'P0002', message = 'Application not found'; end if;
  if a.admission_decision = 'approved' then raise exception using errcode = '23514', message = 'CURRENTLY_ADMITTED'; end if;
  code := coalesce(nullif(a.student_id, ''), nullif(a.pay_reference, ''), upper(left(a.id::text, 8)));
  select count(*), coalesce(sum(paid_ngn), 0) into n, total from public.payments where application_id = a.id;
  select count(*) into docs from public.student_documents where application_id = a.id;
  insert into public.application_erasure_register(application_id, reference, previous_decision, actor, reason, detached_payments, amount_paid_ngn)
    values (a.id, code, a.admission_decision, p_actor, left(p_reason, 800), n, total) on conflict (application_id) do nothing;
  update public.student_documents set application_id = null, status = case when document_key like 'payment_receipt%' then status else 'replaced' end,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('erased_application_id', a.id, 'detached_at', now(), 'erasure_reference', code) where application_id = a.id;
  update public.document_jobs set application_id = null, metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('erased_application_id', a.id, 'retained_for_audit', true) where application_id = a.id;
  update public.payments set application_id = null where application_id = a.id;
  update public.manual_import_rows set application_id = null where application_id = a.id;
  delete from public.manual_registration_sources where application_id = a.id;
  delete from public.document_issuance_reviews where application_id = a.id;
  delete from public.student_portal_transitions where application_id = a.id;
  if coalesce(a.passport_path, '') <> '' then insert into public.file_cleanup_queue(bucket, path) values ('passports', a.passport_path) on conflict do nothing; end if;
  delete from public.applications where id = a.id;
  return jsonb_build_object('ok', true, 'reference', code, 'passport_path', a.passport_path, 'detached_payments', n, 'retained_documents', docs);
end $$;

create or replace function public.admin_delete_nonadmitted(p_application uuid, p_confirm text, p_reason text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; j jsonb; who text; why text := coalesce(nullif(trim(p_reason), ''), 'Not admitted');
begin
  if auth.uid() is null or not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  select * into a from public.applications where id = p_application;
  if not found then raise exception using errcode = 'P0002', message = 'Application not found'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> upper(coalesce(nullif(a.student_id, ''), nullif(a.pay_reference, ''), left(a.id::text, 8))) then raise exception using errcode = '22023', message = 'Reference confirmation does not match'; end if;
  j := public.application_remove(p_application, auth.uid(), why);
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Administrator'), 'application_deleted', j->>'reference',
    left(why, 800) || ' | preserved payments: ' || (j->>'detached_payments') || ' | retained documents: ' || (j->>'retained_documents'));
  return j;
end $$;

create or replace function public.retention_apply(p_key text, p_months integer, p_delete boolean) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare before timestamptz; n bigint := 0; x uuid;
begin
  if p_key = 'not_admitted' then
    if p_months is null or p_months not between 1 and 365 then raise exception using errcode = '22023', message = 'Choose between 1 and 365 days.'; end if;
    before := now() - make_interval(days => p_months);
    if not p_delete then return (select count(*) from public.not_admitted_due(before)); end if;
    for x in select d from public.not_admitted_due(before) d limit 500 loop
      -- One record that cannot be removed never stops the others.
      begin
        perform 1 from public.applications where id = x for update;
        continue when not exists (select 1 from public.applications a where a.id = x and public.application_kept_reason(a) is null);
        perform public.application_remove(x, null, 'Not admitted: no activity for ' || p_months || ' days'); n := n + 1;
      exception when others then raise warning 'not_admitted % kept: %', x, sqlerrm; end;
    end loop;
    return n;
  end if;
  if p_months is null or p_months not between 3 and 120 then raise exception using errcode = '22023', message = 'Choose between 3 and 120 months.'; end if;
  before := now() - make_interval(months => p_months);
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
  else raise exception using errcode = '22023', message = 'Unknown record-keeping rule.'; end if;
  return n;
end $$;
drop function if exists public.retention_old_unpaid(timestamptz);

create or replace function public.retention_run() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x public.retention_rules%rowtype; n bigint;
begin
  for x in select * from public.retention_rules where enabled order by key loop
    n := public.retention_apply(x.key, x.months, true);
    update public.retention_rules set last_run = now(), last_removed = n where key = x.key;
    if n > 0 then insert into public.audit_log(actor, actor_name, action, target, note) values (null, 'Record-keeping rule', 'retention.applied', x.key,
      case when x.key = 'not_admitted' then n || ' not admitted record(s) deleted after ' || x.months || ' days without activity' else n || ' old record(s) cleared, older than ' || x.months || ' months' end); end if;
  end loop;
end $$;

create or replace function public.retention_save(p_key text, p_months integer, p_enabled boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; unit text := case when p_key = 'not_admitted' then ' days' else ' months' end;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  if p_enabled is null then raise exception using errcode = '22023', message = 'Choose on or off.'; end if;
  perform public.retention_apply(p_key, p_months, false); -- checks the rule and the period
  select full_name into who from public.staff where id = auth.uid();
  update public.retention_rules set months = p_months, enabled = p_enabled, updated_at = now(), updated_by_name = coalesce(who, 'Administrator') where key = p_key;
  if not found then raise exception using errcode = '22023', message = 'Unknown record-keeping rule.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), coalesce(who, 'Administrator'), 'retention.changed', p_key, case when p_enabled then 'Switched on: clear after ' || p_months || unit else 'Switched off' end);
end $$;

-- For the Applicants page: when each record is deleted, or why it is kept.
create or replace function public.applicants_clearing() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.retention_rules%rowtype;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access required'; end if;
  select * into r from public.retention_rules where key = 'not_admitted';
  return jsonb_build_object('on', coalesce(r.enabled, false), 'days', r.months, 'files', (select count(*) from public.file_cleanup_queue),
    'rows', coalesce((select jsonb_object_agg(a.id, case when k is not null then jsonb_build_object('kept', k)
        else jsonb_build_object('left', greatest(0, ceil(extract(epoch from public.application_last_activity(a) + make_interval(days => r.months) - now()) / 86400)::int)) end)
      from public.applications a, lateral (select public.application_kept_reason(a) k) q where a.admission_decision <> 'approved' and a.admin_archived_at is null), '{}'::jsonb));
end $$;

do $$ declare f text; begin
  foreach f in array array['application_last_activity(public.applications)','application_kept_reason(public.applications)','not_admitted_due(timestamptz)','application_remove(uuid,uuid,text)','retention_apply(text,integer,boolean)','retention_run()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
  foreach f in array array['applicants_clearing()','admin_delete_nonadmitted(uuid,text,text)','retention_save(text,integer,boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
end $$;
