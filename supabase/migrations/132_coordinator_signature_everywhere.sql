-- V20.39: a signature added after an approval is put on the documents that are still waiting for it.
-- The approval itself is not touched, and a document that already carries a signature keeps it.
create table if not exists public.signatures_added(
  kind text not null check (kind in ('admission', 'deferment', 'result', 'review')),
  record text not null,
  signature_id uuid not null references public.staff_signatures(id),
  added_at timestamptz not null default now(),
  primary key (kind, record));
alter table public.signatures_added enable row level security;
revoke all on public.signatures_added from public, anon, authenticated;
grant select on public.signatures_added to service_role;
comment on table public.signatures_added is 'Signatures put on an approval that was given before the signature was saved. Written by signature_add_waiting only.';

create or replace function public.coordinator_signature() returns uuid language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select g.id from public.staff_signatures g join public.staff t on t.id = g.staff_id and t.status = 'approved' and t.role = 'academic' where g.retired_at is null order by g.created_at desc limit 1 $$;

create or replace function public.signature_add_waiting(p_staff uuid) returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare s uuid; lead boolean; n integer := 0; k integer;
begin
  select g.id, t.role = 'academic' into s, lead from public.staff_signatures g join public.staff t on t.id = g.staff_id and t.status = 'approved' where g.staff_id = p_staff and g.retired_at is null;
  if s is null then return 0; end if;
  insert into public.signatures_added(kind, record, signature_id) select 'result', e.id::text, s from public.exam_results e
    where e.approved_signature is null and (e.approved_at is not null or e.published_at is not null) and (e.approved_by = p_staff or lead) on conflict do nothing;
  get diagnostics n = row_count;
  insert into public.signatures_added(kind, record, signature_id) select 'review', d.application_id || ':' || d.document_key, s from public.document_issuance_reviews d
    where d.academic_signature is null and d.academic_review_at is not null and (d.academic_review_by = p_staff or lead) on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  if lead then
    insert into public.signatures_added(kind, record, signature_id) select 'admission', a.id::text, s from public.applications a where a.admission_signature is null and a.admission_decision = 'approved' on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
    insert into public.signatures_added(kind, record, signature_id) select 'deferment', d.id::text, s from public.deferments d where d.decision_signature is null and d.status = 'approved' on conflict do nothing;
    get diagnostics k = row_count; n := n + k;
  end if;
  if n > 0 then insert into public.audit_log(actor, actor_name, action, target, note) select t.id, t.full_name, 'signature_added_to_documents', t.id::text, n || ' approved record' || case when n = 1 then '' else 's' end from public.staff t where t.id = p_staff; end if;
  return n;
end $$;

-- Who signs one document: the signature kept with the approval, or the one added later. [signature, date, staff, title]
create or replace function public.document_signatures(p_application uuid, p_key text) returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare own uuid; late uuid; at_ timestamptz; who uuid; rec text; k text; reg jsonb;
begin
  if p_key = 'admission_letter' then
    select a.admission_signature, a.reviewed_at, a.reviewed_by, a.id::text, 'admission' into own, at_, who, rec, k from public.applications a where a.id = p_application and a.admission_decision = 'approved';
  elsif p_key = 'deferment_letter' then
    select d.decision_signature, d.decided_at, d.decided_by, d.id::text, 'deferment' into own, at_, who, rec, k from public.deferments d where d.application_id = p_application and d.status = 'approved' order by d.decided_at desc nulls last limit 1;
  elsif p_key in ('result_statement', 'academic_transcript', 'certificate') then
    select d.academic_signature, d.academic_review_at, d.academic_review_by, d.application_id || ':' || d.document_key, 'review', jsonb_build_array(d.registrar_signature, d.registrar_approval_at, d.registrar_approval_by, 'Registrar')
      into own, at_, who, rec, k, reg from public.document_issuance_reviews d where d.application_id = p_application and d.document_key = p_key and d.academic_review_at is not null;
  end if;
  if rec is null then return '[]'::jsonb; end if;
  if own is null then
    select x.signature_id, greatest(at_, g.created_at) into late, at_ from (select 1) z left join public.signatures_added x on x.kind = k and x.record = rec left join public.staff_signatures g on g.id = x.signature_id;
  end if;
  return jsonb_build_array(jsonb_build_array(coalesce(own, late), at_, who, 'Academic Coordinator')) || case when reg is null then '[]'::jsonb else jsonb_build_array(reg) end;
end $$;
revoke all on function public.coordinator_signature(), public.signature_add_waiting(uuid), public.document_signatures(uuid, text) from public, anon, authenticated;
grant execute on function public.document_signatures(uuid, text) to service_role;

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
-- An admission or deferment approved by someone else is signed by the coordinator, once the coordinator has a signature.
select pg_temp.patch('public.sign_on_approval()', $a$new.admission_signature := public.signature_needed(coalesce(auth.uid(), new.reviewed_by));$a$,
  $b$who := coalesce(auth.uid(), new.reviewed_by); new.admission_signature := coalesce(case when not exists (select 1 from public.staff where id = who and role = 'academic') then public.coordinator_signature() end, public.signature_needed(who));$b$);
select pg_temp.patch('public.sign_on_approval()', $a$new.decision_signature := public.signature_needed(coalesce(auth.uid(), new.decided_by));$a$,
  $b$who := coalesce(auth.uid(), new.decided_by); new.decision_signature := coalesce(case when not exists (select 1 from public.staff where id = who and role = 'academic') then public.coordinator_signature() end, public.signature_needed(who));$b$);
select pg_temp.patch('public.my_signature_save(text,text)', $a$'signature_saved', s.id::text, p_method);
  return public.my_signature();$a$, $b$'signature_saved', s.id::text, p_method);
  return public.my_signature() || jsonb_build_object('added', public.signature_add_waiting(s.id));$b$);
select pg_temp.patch('public.my_signature()', $a$'name', s.full_name, 'title'$a$, $b$'name', s.full_name, 'lead', s.role = 'academic', 'title'$b$);
-- The result slip.
select pg_temp.patch('public.my_full_result()', $a$(select public.signature_json(e.approved_signature, e.approved_at) from public.exam_results e join$a$, $b$(select public.signature_json(coalesce(e.approved_signature, w.signature_id), e.approved_at) from public.exam_results e left join public.signatures_added w on w.kind = 'result' and w.record = e.id::text join$b$);
select pg_temp.patch('public.my_full_result()', 'e.published_at is not null and e.approved_signature is not null order by e.approved_at desc nulls last', 'e.published_at is not null and coalesce(e.approved_signature, w.signature_id) is not null order by e.approved_at desc nulls last');
-- A mark taken back loses the signature that was added to it, like its own.
create or replace function public.signature_take_back() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin delete from public.signatures_added where kind = 'result' and record = old.id::text; return null; end $$;
revoke all on function public.signature_take_back() from public, anon, authenticated;
drop trigger if exists z_signature_take_back on public.exam_results;
create trigger z_signature_take_back after update on public.exam_results for each row when (old.approved_at is not null and new.approved_at is null) execute function public.signature_take_back();
-- Signatures that are already saved: the approver's own first, then the coordinator's.
select public.signature_add_waiting(t.id) from public.staff t join public.staff_signatures g on g.staff_id = t.id and g.retired_at is null where t.status = 'approved' order by (t.role = 'academic'), g.created_at;
