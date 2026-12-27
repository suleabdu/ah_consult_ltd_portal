-- V20.26: intakes can be edited, archived and (when never used) deleted; payments can be marked as test money,
-- which leaves every total, and test payments can be cleared. No existing intake or payment is changed here.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

create or replace function public.staff_name_or(p_other text default 'Staff')
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select full_name from public.staff where id = auth.uid()), p_other) $$;
revoke all on function public.staff_name_or(text) from public, anon, authenticated;

-- ---------- 1. intakes ----------
alter table public.intakes add column if not exists archived_at timestamptz, add column if not exists archived_by uuid;
alter table public.intakes drop constraint if exists intakes_archived_closed;
alter table public.intakes add constraint intakes_archived_closed check (archived_at is null or is_active is false);

-- Deleting goes through admin_delete_intake only: exams and materials would otherwise quietly lose their intake.
drop policy if exists staff_write on public.intakes;
drop policy if exists staff_insert on public.intakes;
drop policy if exists staff_update on public.intakes;
create policy staff_insert on public.intakes for insert with check (public.can_write('intakes'));
create policy staff_update on public.intakes for update using (public.can_write('intakes')) with check (public.can_write('intakes'));

create or replace function public.intake_use(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(k, n) filter (where n > 0), '{}'::jsonb) from (
    select 'applications' k, count(*) n from public.applications where intake_id = p_id
    union all select 'student IDs', count(*) from public.student_id_reservations where intake_id = p_id
    union all select 'lectures', count(*) from public.lectures where intake_id = p_id
    union all select 'assignments', count(*) from public.assignments where intake_id = p_id
    union all select 'exams', (select count(*) from public.portal_exams where intake_id = p_id) + (select count(*) from public.exams where intake_id = p_id)
    union all select 'course materials', count(*) from public.course_materials where intake_id = p_id
    union all select 'deferral requests', count(*) from public.deferments where return_intake_id = p_id
    union all select 'payment attempts', count(*) from public.payment_attempts where intake_id = p_id) x $$;
revoke all on function public.intake_use(uuid) from public, anon, authenticated;

create or replace function public.admin_intake_use()
returns table(id uuid, used jsonb) language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.can_write('intakes') then raise exception using errcode = '42501', message = 'Your role cannot change intakes.'; end if;
  return query select i.id, public.intake_use(i.id) from public.intakes i;
end $$;

create or replace function public.admin_update_intake(p_id uuid, p_label text, p_opens timestamptz, p_closes timestamptz)
returns public.intakes language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.intakes; was public.intakes; l text := regexp_replace(btrim(coalesce(p_label, '')), '\s+', ' ', 'g');
begin
  if not public.can_write('intakes') then raise exception using errcode = '42501', message = 'Your role cannot change intakes.'; end if;
  if length(l) not between 3 and 80 then raise exception using errcode = '22023', message = 'Give the intake a name of 3 to 80 characters.'; end if;
  if p_opens is null or p_closes is null then raise exception using errcode = '22023', message = 'Enter an opening date and a closing date.'; end if;
  if p_closes <= p_opens then raise exception using errcode = '22023', message = 'The closing date must be after the opening date.'; end if;
  select * into was from public.intakes where id = p_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'This intake no longer exists.'; end if;
  if was.archived_at is not null then raise exception using errcode = '22023', message = 'Restore this intake before you change it.'; end if;
  if exists (select 1 from public.intakes x where x.id <> p_id and lower(btrim(x.label)) = lower(l)) then
    raise exception using errcode = '22023', message = 'Another intake already has this name.'; end if;
  -- Student IDs carry the intake's year and month, so those follow the dates only while the intake is unused.
  update public.intakes set label = l, opens_at = p_opens, closes_at = p_closes,
    year = case when public.intake_use(p_id) = '{}' then extract(year from p_opens at time zone 'Africa/Lagos')::int else year end,
    month = case when public.intake_use(p_id) = '{}' then extract(month from p_opens at time zone 'Africa/Lagos')::int else month end
   where id = p_id returning * into i;
  if i is distinct from was then
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'intake_changed', i.label,
      concat_ws(' | ', case when was.label <> i.label then 'Name was ' || was.label end,
        case when was.opens_at is distinct from i.opens_at then 'Opening was ' || to_char(was.opens_at at time zone 'Africa/Lagos', 'DD Mon YYYY') end,
        case when was.closes_at is distinct from i.closes_at then 'Closing was ' || to_char(was.closes_at at time zone 'Africa/Lagos', 'DD Mon YYYY') end));
  end if;
  return i;
end $$;

create or replace function public.admin_archive_intake(p_id uuid, p_archive boolean)
returns public.intakes language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.intakes;
begin
  if not public.can_write('intakes') then raise exception using errcode = '42501', message = 'Your role cannot change intakes.'; end if;
  select * into i from public.intakes where id = p_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'This intake no longer exists.'; end if;
  if (i.archived_at is not null) = coalesce(p_archive, true) then return i; end if;
  if p_archive is false then
    update public.intakes set archived_at = null, archived_by = null where id = p_id returning * into i;
  else
    if exists (select 1 from public.applications where intake_id = p_id and status not in ('expired','rejected') and coalesce(admission_decision, 'pending') not in ('approved','rejected')) then
      raise exception using errcode = '22023', message = 'Some applications in this intake are still waiting for a decision. Decide them before you archive it.'; end if;
    update public.intakes set archived_at = now(), archived_by = auth.uid(), is_active = false where id = p_id returning * into i;
  end if;
  insert into public.audit_log(actor, actor_name, action, target) values (auth.uid(), public.staff_name_or(), case when p_archive is false then 'intake_restored' else 'intake_archived' end, i.label);
  return i;
end $$;

create or replace function public.admin_delete_intake(p_id uuid, p_confirm text, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.intakes; used jsonb;
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can delete an intake.'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception using errcode = '22023', message = 'Give a reason of at least 5 characters.'; end if;
  select * into i from public.intakes where id = p_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'This intake no longer exists.'; end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(btrim(i.label)) then raise exception using errcode = '22023', message = 'The name you typed does not match this intake.'; end if;
  used := public.intake_use(p_id);
  if used <> '{}' then raise exception using errcode = '22023', message = 'This intake has been used (' || (select string_agg(value || ' ' || key, ', ' order by key) from jsonb_each_text(used)) || '). Archive it instead.'; end if;
  delete from public.intake_counters where intake_id = p_id;
  delete from public.intakes where id = p_id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'intake_deleted', i.label, left(btrim(p_reason), 500));
end $$;

-- ---------- 2. test payments ----------
alter table public.payments add column if not exists is_test boolean not null default false, add column if not exists test_note text,
  add column if not exists test_marked_by uuid, add column if not exists test_marked_at timestamptz;

-- A payment made through a method in test mode is test money from the start.
create or replace function public.payment_test_from_method()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare m text;
begin
  if new.is_test then return new; end if;
  if new.reference like 'ADD-%' then select mode into m from public.payment_providers where is_default and enabled limit 1;
  else select pay_mode into m from public.applications where id = new.application_id; end if;
  if m = 'test' then new.is_test := true; new.test_note := 'Paid through a method in test mode'; new.test_marked_at := now(); end if;
  return new;
end $$;
revoke all on function public.payment_test_from_method() from public, anon, authenticated;
drop trigger if exists payment_test_from_method on public.payments;
create trigger payment_test_from_method before insert on public.payments for each row execute function public.payment_test_from_method();

-- One rule for "real money", used by Home, Reports and the Payments page.
create or replace function public.payment_kind(p public.payments)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case when p.is_test then 'test' when p.verified_at is not null and coalesce(p.expected_ngn, 0) > 0 and p.paid_ngn >= p.expected_ngn then 'real' else 'unconfirmed' end $$;
revoke all on function public.payment_kind(public.payments) from public, anon;

create or replace function public.payment_totals()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.can_read('payments') or public.can_read('applications')) then raise exception using errcode = '42501', message = 'Your role cannot see payments.'; end if;
  return (select jsonb_build_object('real', jsonb_build_object('count', count(*) filter (where k = 'real'), 'ngn', coalesce(sum(n) filter (where k = 'real'), 0)),
    'test', jsonb_build_object('count', count(*) filter (where k = 'test'), 'ngn', coalesce(sum(n) filter (where k = 'test'), 0)),
    'unconfirmed', jsonb_build_object('count', count(*) filter (where k = 'unconfirmed'), 'ngn', coalesce(sum(n) filter (where k = 'unconfirmed'), 0)))
    from (select public.payment_kind(p) k, coalesce(p.paid_ngn, 0)::bigint n from public.payments p) x);
end $$;

create or replace function public.payment_register(p_limit integer default 300)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.can_read('payments') then raise exception using errcode = '42501', message = 'Your role cannot see payments.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.paid_at desc nulls last) from (
    select p.id, p.reference, p.paid_ngn, coalesce(p.paid_at, p.created_at) paid_at, public.payment_kind(p) kind, p.source, p.test_note,
      a.id application_id, a.student_id, coalesce(p.raw_event->>'course', '') course,
      coalesce(nullif(btrim(concat_ws(' ', a.form_data->>'firstName', a.form_data->>'surname')), ''), pr.full_name, dp.full_name) payer
    from public.payments p left join public.applications a on a.id = p.application_id left join public.profiles pr on pr.id = a.user_id
    left join lateral (select f.full_name from public.student_documents d join public.profiles f on f.id = d.user_id where d.metadata->>'payment_id' = p.id::text limit 1) dp on true
    order by coalesce(p.paid_at, p.created_at) desc nulls last limit least(1000, greatest(1, coalesce(p_limit, 300)))) t), '[]'::jsonb);
end $$;

create or replace function public.admin_mark_payments_test(p_ids uuid[], p_test boolean, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare x public.payments; n integer := 0;
begin
  if not (public.has_role('administrator', 'finance') and public.can_write('payments')) then raise exception using errcode = '42501', message = 'Only finance or an administrator can do this.'; end if;
  if p_test is null or coalesce(cardinality(p_ids), 0) not between 1 and 200 then raise exception using errcode = '22023', message = 'Choose between 1 and 200 payments.'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception using errcode = '22023', message = 'Give a reason of at least 5 characters.'; end if;
  for x in select * from public.payments where id = any(p_ids) and is_test is distinct from p_test order by id for update loop
    update public.payments set is_test = p_test, test_note = case when p_test then left(btrim(p_reason), 300) end, test_marked_by = auth.uid(), test_marked_at = now() where id = x.id;
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), case when p_test then 'payment_marked_test' else 'payment_marked_real' end,
      x.reference, 'NGN ' || coalesce(x.paid_ngn, 0) || ' | ' || left(btrim(p_reason), 500));
    n := n + 1;
  end loop;
  return n;
end $$;

alter table public.file_cleanup_queue drop constraint if exists file_cleanup_queue_bucket_check;
alter table public.file_cleanup_queue add constraint file_cleanup_queue_bucket_check check (bucket in ('passports', 'issued-documents'));

-- Only payments already marked as test can go. The receipts made for them go too; the activity log keeps what was removed and why.
create or replace function public.admin_clear_test_payments(p_ids uuid[], p_confirm text, p_reason text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare ids uuid[]; docs uuid[]; apps uuid[]; n integer;
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can clear payments.'; end if;
  if upper(btrim(coalesce(p_confirm, ''))) <> 'CLEAR' then raise exception using errcode = '22023', message = 'Type CLEAR to confirm.'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception using errcode = '22023', message = 'Give a reason of at least 10 characters.'; end if;
  perform 1 from public.payments where id = any(p_ids) order by id for update;
  select array_agg(id), array_agg(distinct application_id) filter (where application_id is not null) into ids, apps from public.payments where id = any(p_ids);
  n := coalesce(cardinality(ids), 0);
  if n = 0 then return 0; end if;
  if n > 200 then raise exception using errcode = '22023', message = 'Choose up to 200 payments.'; end if;
  if exists (select 1 from public.payments where id = any(ids) and not is_test) then raise exception using errcode = '22023', message = 'A real payment cannot be cleared. Mark it as test first, if that is what it is.'; end if;
  if exists (select 1 from public.applications where id = any(apps) and status in ('paid', 'pending_payment')) then
    raise exception using errcode = '22023', message = 'An applicant is still completing the form for one of these payments. Wait for the form, or delete that application first.'; end if;
  if exists (select 1 from public.course_additions where payment_id = any(ids) and status not in ('approved', 'rejected')) then
    raise exception using errcode = '22023', message = 'An extra course is still waiting for approval with one of these payments. Decide it first.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note)
    select auth.uid(), public.staff_name_or(), 'test_payment_cleared', reference, 'NGN ' || coalesce(paid_ngn, 0) || ' | ' || left(btrim(p_reason), 500) from public.payments where id = any(ids);
  select array_agg(id) into docs from public.student_documents where document_type = 'payment_receipt' and metadata->>'payment_id' = any(ids::text[]);
  insert into public.file_cleanup_queue(bucket, path) select 'issued-documents', f from (
    select metadata->>'pdf_path' f from public.student_documents where id = any(docs) union select pdf_path from public.document_style_reprints where document_id = any(docs)) q where f is not null on conflict do nothing;
  delete from public.document_style_reprints where document_id = any(docs);
  -- An older queue table that only the live project still has; it also points at the documents.
  if to_regclass('public.official_document_queue') is not null then execute 'delete from public.official_document_queue where document_id = any($1)' using docs; end if;
  delete from public.student_documents where id = any(docs);
  update public.course_additions set payment_id = null where payment_id = any(ids);
  delete from public.payments where id = any(ids);
  update public.applications a set paid_at = null where a.id = any(apps) and not exists (select 1 from public.payments p where p.application_id = a.id);
  return n;
end $$;

do $$ declare f text; begin
  foreach f in array array['admin_intake_use()', 'admin_update_intake(uuid,text,timestamptz,timestamptz)', 'admin_archive_intake(uuid,boolean)', 'admin_delete_intake(uuid,text,text)',
    'payment_totals()', 'payment_register(integer)', 'admin_mark_payments_test(uuid[],boolean,text)', 'admin_clear_test_payments(uuid[],text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- ---------- 3. Reports counts the same money as Home ----------
select pg_temp.patch('public.management_analytics()', $a$(select count(*) from payments where coalesce(paid_ngn,0)>=coalesce(expected_ngn,0))$a$, $b$(select count(*) from payments p where public.payment_kind(p)='real')$b$);
select pg_temp.patch('public.management_analytics()', $a$(select coalesce(sum(paid_ngn),0) from payments where coalesce(paid_ngn,0)>=coalesce(expected_ngn,0))$a$, $b$(select coalesce(sum(paid_ngn),0) from payments p where public.payment_kind(p)='real')$b$);
