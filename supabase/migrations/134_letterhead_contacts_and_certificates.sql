-- V20.40: how the contact details appear on documents and slips, and certificates that the Academic Coordinator approves.

-- ---------- letterhead ----------
do $$ declare t text; begin
  foreach t in array array['institution_document_identity','institution_document_identity_profiles'] loop
    execute format('alter table public.%I add column if not exists contact_align text not null default ''auto'', add column if not exists contact_layout text not null default ''together'', add column if not exists contact_hidden text[] not null default ''{}''', t);
    execute format('alter table public.%I drop constraint if exists %I, drop constraint if exists %I, drop constraint if exists %I', t, t || '_contact_align_check', t || '_contact_layout_check', t || '_contact_hidden_check');
    -- auto = the same side as the logo and name
    execute format('alter table public.%I add constraint %I check (contact_align in (''auto'',''left'',''center'',''right'')), add constraint %I check (contact_layout in (''together'',''separate'')), add constraint %I check (contact_hidden <@ array[''registration_no'',''organisation_tagline'',''postal_address'',''phone'',''email'',''website''])',
      t, t || '_contact_align_check', t || '_contact_layout_check', t || '_contact_hidden_check');
  end loop;
end $$;
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch('public.ahct_publish_document_identity(uuid,uuid)', 'contact_size=p.contact_size,', 'contact_size=p.contact_size,contact_align=p.contact_align,contact_layout=p.contact_layout,contact_hidden=p.contact_hidden,');
select pg_temp.patch('public.portal_exam_slip_identity()', $a$'contact_size', contact_size,$a$, $b$'contact_size', contact_size, 'contact_align', contact_align, 'contact_layout', contact_layout, 'contact_hidden', contact_hidden,$b$);
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', 'phone,email,website,', 'phone,email,website,contact_align,contact_layout,contact_hidden,');
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', 'p.phone,p.email,p.website,', 'p.phone,p.email,p.website,p.contact_align,p.contact_layout,p.contact_hidden,');

-- ---------- certificates ----------
-- The coordinator's approval is the one decision: it signs the certificate and gives it to the student.
create or replace function public.certificate_release(p_application uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; v jsonb; d public.student_documents%rowtype; was text;
begin
  if auth.uid() is null or not public.has_role('academic') then raise exception using errcode = '42501', message = 'Only the Academic Coordinator approves certificates.'; end if;
  select * into a from public.applications where id = p_application for update;
  v := public.ahct_academic_document_eligibility(p_application, 'certificate');
  if (v->>'eligible')::boolean is distinct from true then raise exception using errcode = '22023', message = v->>'reason'; end if;
  insert into public.document_issuance_reviews(application_id, document_key, academic_review_by, academic_review_at, review_note, approved_snapshot, academic_signature)
    values (a.id, 'certificate', auth.uid(), now(), left(btrim(p_note), 600), v, public.signature_needed())
    on conflict (application_id, document_key) do update set academic_review_by = excluded.academic_review_by, academic_review_at = excluded.academic_review_at, academic_signature = excluded.academic_signature,
      registrar_signature = null, registrar_approval_by = null, registrar_approval_at = null, review_note = excluded.review_note, approved_snapshot = excluded.approved_snapshot;
  perform public.document_make_room(a.id, 'certificate');
  -- A certificate from an earlier programme of the same student stays, under its own name.
  update public.student_documents set document_key = 'certificate:' || id where user_id = a.user_id and document_key = 'certificate' and application_id is distinct from a.id;
  select * into d from public.student_documents where user_id = a.user_id and document_key = 'certificate' for update; was := d.status;
  if d.id is null then
    insert into public.student_documents(user_id, application_id, title, document_type, status, document_key, issued_at, metadata)
      values (a.user_id, a.id, 'Certificate of Completion', 'certificate', 'available', 'certificate', now(), jsonb_build_object('issuance_review', true)) returning * into d;
  elsif not (coalesce(d.metadata, '{}') ? 'pdf_path') then
    update public.student_documents set status = 'available', issued_at = now() where id = d.id;
  end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'certificate_issued', coalesce(a.student_id, a.id::text), 'approved by the coordinator and given to the student: ' || left(btrim(p_note), 300));
  if was is distinct from 'available' then
    insert into public.student_notifications(user_id, title, message, kind, action_url, metadata) values (a.user_id, 'Your certificate is ready', 'The Academic Coordinator approved your Certificate of Completion. Open Documents to download it.', 'success', 'portal#documents', jsonb_build_object('application_id', a.id, 'document_id', d.id));
  end if;
  return d.id;
end $$;
revoke all on function public.certificate_release(uuid, text) from public, anon, authenticated;

create or replace function public.admin_issue_certificates(p_applications uuid[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid; v jsonb; ok jsonb := '[]'; skipped jsonb := '[]';
begin
  if auth.uid() is null or not public.has_role('academic') then raise exception using errcode = '42501', message = 'Only the Academic Coordinator approves certificates.'; end if;
  if p_applications is null or cardinality(p_applications) not between 1 and 50 then raise exception using errcode = '22023', message = 'Choose 1 to 50 students.'; end if;
  foreach aid in array p_applications loop
    v := public.ahct_academic_document_eligibility(aid, 'certificate');
    if (v->>'eligible')::boolean is distinct from true then skipped := skipped || jsonb_build_object('id', aid, 'reason', v->>'reason');
    else perform public.certificate_release(aid, 'Every course is passed and published'); ok := ok || to_jsonb(aid); end if;
  end loop;
  return jsonb_build_object('issued', ok, 'skipped', skipped);
end $$;
revoke all on function public.admin_issue_certificates(uuid[]) from public, anon;
grant execute on function public.admin_issue_certificates(uuid[]) to authenticated;

select pg_temp.patch('public.ahct_review_document_issuance(uuid,text,text)', $a$ if public.has_role('academic') then$a$, $b$ if p_key='certificate' then
   perform public.certificate_release(p_application,trim(p_note));
   return jsonb_build_object('ok',true,'document_key',p_key,'eligibility',verdict,'stage','released');
 end if;
 if public.has_role('academic') then$b$);

-- Who is ready for a certificate, and who has one. Only the coordinator approves or downloads; the others read.
create or replace function public.certificate_register() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.has_role('academic','administrator','registrar') then raise exception using errcode = '42501', message = 'Your role cannot see this list.'; end if;
  return coalesce((select jsonb_agg(x.j order by x.state <> 'ready', x.at desc nulls last, x.nm) from (
    select z.*, jsonb_build_object('application_id', z.id, 'name', z.nm, 'student_id', z.student_id, 'intake', z.label, 'state', z.state, 'reason', case when z.state = 'waiting' then z.v->>'reason' end, 'document_id', z.doc, 'approved_at', z.at, 'approved_by', z.who) j from (
      select a.id, a.student_id, i.label, coalesce(nullif(btrim(coalesce(a.form_data->>'firstName', '') || ' ' || coalesce(a.form_data->>'surname', '')), ''), p.full_name) nm, e.v, d.id doc, d.issued_at at,
        case when d.id is not null then coalesce(s.full_name, '') end who,
        case when d.id is not null then 'approved' when (e.v->>'eligible')::boolean then 'ready' else 'waiting' end state
      from public.applications a join public.profiles p on p.id = a.user_id left join public.intakes i on i.id = a.intake_id
        cross join lateral (select public.ahct_academic_document_eligibility(a.id, 'certificate') v) e
        left join lateral (select y.id, y.issued_at from public.student_documents y where y.application_id = a.id and y.document_type = 'certificate' and y.status = 'available' order by y.issued_at desc limit 1) d on true
        left join public.document_issuance_reviews r on r.application_id = a.id and r.document_key = 'certificate' left join public.staff s on s.id = r.academic_review_by
      where a.admission_decision = 'approved' and a.admin_archived_at is null and exists (select 1 from public.exam_results q where q.application_id = a.id and q.published_at is not null)) z) x), '[]');
end $$;
revoke all on function public.certificate_register() from public, anon;
grant execute on function public.certificate_register() to authenticated;

-- A published mark that changes takes the certificate back until the coordinator approves again.
select pg_temp.patch('public.withdraw_documents_after_grade_change()', $a$ if tg_op='DELETE' then return old; end if;$a$, $b$ if (tg_op='DELETE' and old.published_at is not null) or (tg_op='UPDATE' and old.published_at is not null and (
   new.published_at is null or old.total is distinct from new.total or old.band is distinct from new.band or old.grading_model is distinct from new.grading_model)) then
  update public.student_documents set status='replaced',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('academic_source_modified_at',now())
   where application_id=aid and document_type='certificate' and status='available';
 end if;
 if tg_op='DELETE' then return old; end if;$b$);
-- No other route puts a certificate on a student's record.
select pg_temp.patch('public.register_student_document(uuid,text,text,text,uuid,text,jsonb)', $a$ if p_user is null or$a$, $b$ if coalesce(p_key,'') like 'certificate%' or p_type='certificate' then raise exception 'Only the Academic Coordinator approves certificates.'; end if;
 if p_user is null or$b$);
select pg_temp.patch('public.issue_document_job(uuid,text,jsonb)', $a$  if j.status='issued' then return j; end if;$a$, $b$  if j.document_key like 'certificate%' then raise exception 'Only the Academic Coordinator approves certificates.'; end if;
  if j.status='issued' then return j; end if;$b$);
select pg_temp.patch('public.verify_document_code(text)', $a$d.document_key in ('certificate',$a$, $b$split_part(d.document_key, ':', 1) in ('certificate',$b$);
