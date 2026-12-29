-- V20.31: five functions are set again to the definitions of migrations 033 to 040, so that every installation runs the same tested version:
-- result statements and transcripts need the coordinator's review and the registrar's approval, and each payment has its own receipt.
CREATE OR REPLACE FUNCTION public.admin_issue_academic_records(p_applications uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare aid uuid; a public.applications%rowtype; review public.document_issuance_reviews%rowtype;
 v jsonb; ok jsonb:='[]'::jsonb; skipped jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not public.has_role('registrar') then raise exception 'Registrar approval required to issue final transcripts'; end if;
 if cardinality(p_applications)>50 then raise exception 'Batch limit is 50'; end if;
 foreach aid in array p_applications loop
  select * into a from public.applications where id=aid;
  select * into review from public.document_issuance_reviews where application_id=aid and document_key='academic_transcript';
  v:=public.ahct_academic_document_eligibility(aid,'academic_transcript');
  if a.id is null or review.registrar_approval_at is null or (v->>'eligible')::boolean is distinct from true then
    skipped:=skipped||jsonb_build_object('id',aid,'reason',coalesce(v->>'reason','Missing two-stage academic and registrar approval'));
  else
    insert into public.student_documents(user_id,application_id,title,document_type,status,document_key,issued_at,metadata)
    values(a.user_id,a.id,'Academic Transcript','transcript','available','academic_transcript',now(),
    jsonb_build_object('issuance_review',true,'published_courses',v->'published_courses'))
    on conflict(user_id,document_key) where document_key is not null
    do update set status='available',issued_at=excluded.issued_at,metadata=excluded.metadata
    where not (public.student_documents.metadata ? 'pdf_path');
    insert into public.audit_log(actor,action,target,note) values(auth.uid(),'transcript_issued',coalesce(a.student_id,aid::text),'approved complete transcript');
    ok:=ok||to_jsonb(aid);
  end if;
 end loop;
 return jsonb_build_object('issued',ok,'skipped',skipped);
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_issue_result_statements(p_applications uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare aid uuid; a public.applications%rowtype; review public.document_issuance_reviews%rowtype;
 v jsonb; ok jsonb:='[]'::jsonb; skipped jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not public.has_role('registrar') then raise exception 'Registrar approval required to issue official statements'; end if;
 if cardinality(p_applications)>50 then raise exception 'Batch limit is 50'; end if;
 foreach aid in array p_applications loop
  select * into a from public.applications where id=aid;
  select * into review from public.document_issuance_reviews where application_id=aid and document_key='result_statement';
  v:=public.ahct_academic_document_eligibility(aid,'result_statement');
  if a.id is null or review.registrar_approval_at is null or (v->>'eligible')::boolean is distinct from true then
    skipped:=skipped||jsonb_build_object('id',aid,'reason',coalesce(v->>'reason','Missing two-stage academic and registrar approval'));
  else
    insert into public.student_documents(user_id,application_id,title,document_type,status,document_key,issued_at,metadata)
    values(a.user_id,a.id,'Academic Result Statement','result','available','result_statement',now(),
      jsonb_build_object('issuance_review',true,'scope',v->>'scope'))
    on conflict(user_id,document_key) where document_key is not null
    do update set status='available',issued_at=excluded.issued_at,metadata=excluded.metadata
    where not (public.student_documents.metadata ? 'pdf_path');
    insert into public.audit_log(actor,action,target,note) values(auth.uid(),'result_statement_issued',coalesce(a.student_id,aid::text),'approved results statement');
    ok:=ok||to_jsonb(aid);
  end if;
 end loop;
 return jsonb_build_object('issued',ok,'skipped',skipped);
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_update_document_template(p_key text, p_letterhead text, p_body text, p_signatory text, p_title text, p_footer text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t public.document_templates%rowtype;
begin
 if auth.uid() is null or not public.has_role('administrator') then raise exception 'Administrator required'; end if;
 if p_key not in ('admission_letter','payment_receipt','academic_transcript','certificate','deferment_letter','result_statement') then raise exception 'Unsupported template'; end if;
 if length(coalesce(p_body,''))>6000 or length(coalesce(p_letterhead,''))>250 or length(coalesce(p_footer,''))>500 or
    length(coalesce(p_signatory,''))>150 or length(coalesce(p_title,''))>150 then raise exception 'Template text too long'; end if;
 if regexp_replace(coalesce(p_body,'')||coalesce(p_footer,''), '\{\{[[:space:]]*(student_name|student_id|intake|programme|payment_reference|payment_amount|issue_date|document_reference)[[:space:]]*\}\}', '', 'gi') ~ '\{\{[^}]*\}\}' then
   raise exception 'An unknown dynamic field was used in the template'; end if;
 update public.document_templates set letterhead=left(trim(coalesce(p_letterhead,'')),250),body_text=trim(coalesce(p_body,'')),
 signatory_name=trim(coalesce(p_signatory,'')),signatory_title=trim(coalesce(p_title,'')),footer_text=trim(coalesce(p_footer,'')),
 version=version+1,updated_at=now() where key=p_key returning * into t;
 if not found then raise exception 'Template not found'; end if;
 insert into public.document_template_versions
 (template_key,version,title,document_type,template_html,created_by,body_text,signatory_name,signatory_title,footer_text,snapshot_complete)
 values(t.key,t.version,t.title,t.document_type,t.template_html,auth.uid(),t.body_text,t.signatory_name,t.signatory_title,t.footer_text,true);
 insert into public.audit_log(actor,action,target,note)
 values(auth.uid(),'document_template_updated',p_key,'Published template revision '||t.version);
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_verified_receipts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.applications%rowtype;
begin
 if new.verified_at is null or coalesce(new.expected_ngn,0)<=0 or
    coalesce(new.paid_ngn,0)<new.expected_ngn or new.application_id is null then return new; end if;
 select * into a from public.applications where id=new.application_id;
 if not found then return new; end if;
 insert into public.student_documents(user_id,application_id,title,document_type,status,document_key,issued_at,metadata)
 values(a.user_id,a.id,'Payment Receipt','payment_receipt','pending','payment_receipt:'||new.id::text,null,
        jsonb_build_object('payment_reference',new.reference,'payment_id',new.id,'source','verified_provider','verified_at',new.verified_at))
 -- The unique document key makes retries safe, and previous PDFs remain untouched.
 on conflict(user_id,document_key) where document_key is not null do nothing;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.finalize_paid_application(p_app uuid, p_form jsonb, p_passport text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.applications%rowtype; i public.intakes%rowtype; n integer; prefix text; sid text; prev integer;
begin
 select * into a from public.applications where id=p_app for update;
 if not found then raise exception 'Application not found'; end if;
 if a.student_id is not null and a.status <> 'paid' then return a.student_id; end if;
 if a.status not in('paid','submitted') then raise exception 'Verified payment required'; end if;
 if not exists(select 1 from public.payments p where p.application_id=a.id and p.verified_at is not null and p.paid_ngn>=p.expected_ngn and p.expected_ngn>0) then
  raise exception 'A verified settled transaction is required'; end if;
 if p_passport is null or p_passport not like a.user_id::text || '/' || a.id::text || '/%' then raise exception 'Invalid passport location'; end if;
 if nullif(trim(coalesce(p_form->>'firstName','')),'') is null or nullif(trim(coalesce(p_form->>'surname','')),'') is null then raise exception 'Applicant name required'; end if;
 if not public.eligible_applicant_dob(p_form->>'dob') then raise exception 'Applicants must be at least 16 years old'; end if;
 if exists(select 1 from public.staff s where s.id=a.user_id) then raise exception 'Staff accounts cannot obtain student IDs'; end if;
 select * into i from public.intakes where id=a.intake_id;
 if not found then raise exception 'Intake unavailable'; end if;
 if a.student_id is not null then
  update public.applications set status='submitted',form_data=coalesce(a.form_data,'{}'::jsonb)||p_form,passport_path=p_passport,submitted_at=coalesce(submitted_at,now()) where id=a.id;
  return a.student_id;
 end if;
 prefix:='AHCT'||lpad((i.year % 100)::text,2,'0')||i.month::text;
 -- Serialize student-number allocation per intake even across simultaneous transactions.
 perform pg_advisory_xact_lock(hashtextextended(a.intake_id::text,1824));
 insert into public.intake_counters(intake_id,last_serial) values(a.intake_id,0) on conflict do nothing;
 select greatest(coalesce(max(substring(s.student_id from length(prefix)+1)::integer),0),0) into prev
 from public.student_id_reservations s where s.intake_id=a.intake_id and s.student_id like prefix || '%'
  and substring(s.student_id from length(prefix)+1) ~ '^[0-9]+$';
 select greatest(coalesce(last_serial,0),coalesce(prev,0)) into n from public.intake_counters where intake_id=a.intake_id for update;
 loop
  n:=n+1; sid:=prefix||lpad(n::text,4,'0');
  exit when not exists(select 1 from public.applications where student_id=sid)
    and not exists(select 1 from public.student_id_reservations where student_id=sid);
 end loop;
 insert into public.student_id_reservations(student_id,intake_id,application_id) values(sid,a.intake_id,a.id);
 update public.applications set status='submitted',form_data=p_form,passport_path=p_passport,student_id=sid,submitted_at=coalesce(submitted_at,now()) where id=a.id;
 update public.intake_counters set last_serial=n where intake_id=a.intake_id;
 return sid;
end $function$
;

