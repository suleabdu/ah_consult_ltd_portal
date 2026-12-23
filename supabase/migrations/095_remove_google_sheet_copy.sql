-- V20.6: the Google Sheet copy is retired. The database is the only record; staff download CSV files when they need a spreadsheet.
-- Triggers go first, so saving an application or a staff member never touches the queue while the rest is removed.
drop trigger if exists app_to_sheet on public.applications;
drop trigger if exists staff_to_sheet on public.staff;

-- The same functions as before, without the Google Sheet lines.
CREATE OR REPLACE FUNCTION public.management_analytics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb;
begin
  if not has_role('administrator','registrar','finance','academic','operations','viewer') then raise exception 'Staff access required'; end if;
  select jsonb_build_object(
    'generated_at',now(),
    'applications_total',(select count(*) from applications),
    'applications_live',(select count(*) from applications where status <> 'expired'),
    'submitted',(select count(*) from applications where status in ('submitted','under_review','approved','rejected')),
    'approved',(select count(*) from applications where admission_decision='approved'),
    'rejected',(select count(*) from applications where admission_decision='rejected'),
    'pending_admission',(select count(*) from applications where status in ('submitted','under_review') and coalesce(admission_decision,'pending') in ('pending','under_review')),
    'payments_verified',(select count(*) from payments where coalesce(paid_ngn,0)>=coalesce(expected_ngn,0)),
    'payment_value_ngn',(select coalesce(sum(paid_ngn),0) from payments where coalesce(paid_ngn,0)>=coalesce(expected_ngn,0)),
    'approved_students',(select count(distinct user_id) from applications where admission_decision='approved'),
    'active_courses',(select count(*) from courses where is_active),
    'active_lecturers',(select count(*) from lecturers where is_active),
    'pending_deferments',(select count(*) from deferments where status='pending'),
    'unpublished_results',(select count(*) from exam_results where published_at is null),
    'published_results',(select count(*) from exam_results where published_at is not null),
    'documents_issued',(select count(*) from student_documents where status='available')
  ) into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_action_center()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare res jsonb;
begin
 if not has_role('administrator','registrar','finance','academic','operations','viewer') then raise exception 'Staff access required'; end if;
 select jsonb_build_object(
  'applications_review',(select count(*) from applications where status in ('paid','submitted','under_review') and coalesce(admission_decision,'pending')='pending'),
  'payments_review',(select count(*) from applications where payment_claimed_at is not null and payment_review='pending'),
  'deferments_review',(select count(*) from deferments where status='pending'),
  'inactive_tutors',(select count(*) from lecturers where is_active=false),
  'students',(select count(distinct user_id) from applications where admission_decision='approved'),
  'active_courses',(select count(*) from courses where is_active=true),
  'unread_notifications',(select count(*) from student_notifications where read_at is null),
  'unpublished_results',(select count(*) from exam_results where published_at is null),
  'locked_results',(select count(*) from exam_results where locked_at is not null)
 ) into res;
 return res;
end $function$;

CREATE OR REPLACE FUNCTION public.system_health_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r jsonb;
begin
 if not public.can_read('governance_health') then raise exception 'System health access required'; end if;
 select jsonb_build_object(
  'generated_at',now(),'database','ok','applications',(select count(*) from public.applications),
  'notifications_24h',(select count(*) from public.student_notifications where created_at>=now()-interval '24 hours'),
  'communications_queued',(select count(*) from public.communication_outbox where status in ('queued','processing')),
  'communications_failed',(select count(*) from public.communication_outbox where status='failed' and created_at>=now()-interval '7 days'),
  'documents_requested',(select count(*) from public.document_jobs where requested_at>=now()-interval '30 days'),
  'documents_issued',(select count(*) from public.document_jobs where status='issued' and issued_at>=now()-interval '30 days'),
  'audit_24h',(select count(*) from public.audit_log where created_at>=now()-interval '24 hours')) into r;
 return r;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_nonadmitted(p_application uuid, p_confirm text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.applications%rowtype; code text; n integer; total numeric; who text; docs integer;
begin
 if auth.uid() is null or not public.has_role('administrator') then raise exception using errcode='42501',message='Administrator access required'; end if;
 if length(trim(coalesce(p_reason,'')))<10 then raise exception using errcode='22023',message='Provide a deletion reason of at least 10 characters'; end if;
 select * into a from public.applications where id=p_application for update;
 if not found then raise exception using errcode='P0002',message='Application not found'; end if;
 if a.admission_decision='approved' then raise exception using errcode='23514',message='CURRENTLY_ADMITTED'; end if;
 if exists(select 1 from public.student_portal_transitions where application_id=a.id) then
  raise exception using errcode='23514',message='PORTAL_TRANSITION_RETAINED';
 end if;
 code:=coalesce(nullif(a.student_id,''),nullif(a.pay_reference,''),upper(left(a.id::text,8)));
 if upper(trim(coalesce(p_confirm,'')))<>upper(code) then raise exception using errcode='22023',message='Reference confirmation does not match'; end if;
 select count(*),coalesce(sum(paid_ngn),0) into n,total from public.payments where application_id=a.id;
 select count(*) into docs from public.student_documents where application_id=a.id;
 insert into public.application_erasure_register(application_id,reference,previous_decision,actor,reason,detached_payments,amount_paid_ngn)
 values(a.id,code,a.admission_decision,auth.uid(),left(trim(p_reason),800),n,total);
 update public.student_documents set application_id=null,
    status=case when document_key='payment_receipt' then status else 'replaced' end,
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('erased_application_id',a.id,'detached_at',now(),'erasure_reference',code)
    where application_id=a.id;
 update public.document_jobs set application_id=null,
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('erased_application_id',a.id,'retained_for_audit',true)
    where application_id=a.id;
 update public.payments set application_id=null where application_id=a.id;
 delete from public.applications where id=a.id;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(who,'Administrator'),'application_deleted',code,
 left(trim(p_reason),800)||' | preserved payments: '||n::text||' | retained documents: '||docs::text);
 return jsonb_build_object('ok',true,'reference',code,'passport_path',a.passport_path,'detached_payments',n,'retained_documents',docs);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_unpaid_draft(p_application uuid, p_confirm text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.applications%rowtype; expected text; actor_name text;
begin
 if auth.uid() is null or not public.has_role('administrator') then
   raise exception using errcode='42501',message='Only an approved administrator may remove a draft.';
 end if;
 if p_application is null or length(trim(coalesce(p_reason,''))) < 5 then
   raise exception using errcode='22023',message='Provide a record and a reason of at least five characters.';
 end if;
 select * into a from public.applications where id=p_application for update;
 if not found then raise exception using errcode='P0002',message='Application not found.'; end if;
 expected := coalesce(nullif(a.student_id,''),nullif(a.pay_reference,''),upper(left(a.id::text,8)));
 if upper(trim(coalesce(p_confirm,''))) <> upper(expected) then
   raise exception using errcode='22023',message='Confirmation does not match the record reference.';
 end if;
 -- Never erase a paid/submitted/approved record or any record linked to finance / documents.
 if a.status not in ('draft','pending_payment','expired')
    or a.paid_at is not null or a.submitted_at is not null or a.payment_claimed_at is not null
    or coalesce(a.admission_decision,'pending') <> 'pending'
    or exists(select 1 from public.payments where application_id=a.id)
    or exists(select 1 from public.document_jobs where application_id=a.id)
    or exists(select 1 from public.student_documents where application_id=a.id) then
   raise exception using errcode='23514',message='This record has payment, admission or document history. Retain it and use an administrative status action instead.';
 end if;
 -- All DB operations below occur in one PostgreSQL transaction. Any FK failure rolls everything back.
 delete from public.applications where id=a.id;
 select full_name into actor_name from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(actor_name,'Administrator'),'application_deleted',expected,left(trim(p_reason),800));
 return jsonb_build_object('ok',true,'reference',expected,'passport_path',a.passport_path,'user_id',a.user_id);
end $function$;

CREATE OR REPLACE FUNCTION public.release_readiness_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  checks jsonb;
  result_payload jsonb;
  profile_fk boolean;
  orphan_apps bigint;
  assessment_ok boolean;
  assignment_ok boolean;
  student_score_privacy_ok boolean;
  total_expr text;
  legacy_rows bigint;
  review_rows bigint;
  failed_comms bigint := 0;
  failed_documents bigint := 0;
  immutable_audit boolean;
  overall text;
begin
  if not has_role('administrator','academic') then raise exception 'Administrator or Academic Coordinator access required'; end if;

  select exists(
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    where c.conrelid='public.applications'::regclass
      and c.confrelid='public.profiles'::regclass and c.contype='f'
      and array_length(c.conkey,1)=1 and a.attname='user_id' and c.convalidated
  ) into profile_fk;
  select count(*) into orphan_apps from public.applications a
    left join public.profiles p on p.id=a.user_id where p.id is null;
  select position('question_ordinal' in pg_get_functiondef('public.submit_assessment(uuid,jsonb)'::regprocedure))>0
    and position('qi.question_ordinal' in pg_get_functiondef('public.submit_assessment(uuid,jsonb)'::regprocedure))>0
    into assessment_ok;
  select position('question_ordinal' in pg_get_functiondef('public.submit_assignment(uuid,uuid,text,text)'::regprocedure))>0
    and position('qi.question_ordinal' in pg_get_functiondef('public.submit_assignment(uuid,uuid,text,text)'::regprocedure))>0
    into assignment_ok;
  select position('er.published_at is not null' in pg_get_functiondef('public.portal_data()'::regprocedure))>0
    and position('when er.published_at is null then jsonb_build_object' in pg_get_functiondef('public.student_academic_record(uuid)'::regprocedure))>0
    into student_score_privacy_ok;
  select pg_get_expr(ad.adbin,ad.adrelid) into total_expr
    from pg_attribute at join pg_attrdef ad on ad.adrelid=at.attrelid and ad.adnum=at.attnum
    where at.attrelid='public.exam_results'::regclass and at.attname='total' and not at.attisdropped;
  select count(*) into legacy_rows from public.exam_results where grading_model='legacy_ca_exam_obj_prac';
  select count(*) into review_rows from public.exam_results where grading_model='needs_review';
  if to_regclass('public.communication_outbox') is not null then
    execute 'select count(*) from public.communication_outbox where status = ''failed''' into failed_comms;
  end if;
  if to_regclass('public.document_jobs') is not null then
    execute 'select count(*) from public.document_jobs where status = ''failed''' into failed_documents;
  end if;
  select exists(select 1 from pg_trigger where tgrelid='public.audit_log'::regclass
    and tgname='audit_log_immutable' and not tgisinternal) into immutable_audit;

  checks := jsonb_build_array(
    jsonb_build_object('key','profile_fk','label','Applications link to profiles','status',case when profile_fk and orphan_apps=0 then 'pass' else 'fail' end,
      'detail',case when profile_fk and orphan_apps=0 then 'Validated foreign key exists and no orphan applications were found.' else format('Validated FK: %s; applications with missing profiles: %s.',profile_fk,orphan_apps) end),
    jsonb_build_object('key','assessment_ord','label','Exam assessment question indexing','status',case when assessment_ok then 'pass' else 'fail' end,
      'detail',case when assessment_ok then 'Uses the explicitly qualified question_ordinal column.' else 'Assessment function does not contain the expected qualified ordinality alias.' end),
    jsonb_build_object('key','assignment_ord','label','Assignment question indexing','status',case when assignment_ok then 'pass' else 'fail' end,
      'detail',case when assignment_ok then 'Uses the explicitly qualified question_ordinal column.' else 'Assignment function does not contain the expected qualified ordinality alias.' end),
    jsonb_build_object('key','student_score_privacy','label','Unpublished grades are hidden from students','status',case when student_score_privacy_ok then 'pass' else 'fail' end,
      'detail',case when student_score_privacy_ok then 'Student RPCs return numeric score components only after publication.' else 'Review portal_data/student_academic_record: a student response may still include draft scores.' end),
    jsonb_build_object('key','grading_model','label','Grading model compatibility','status',case when total_expr like '%grading_model%' and total_expr like '%exam_obj%' and total_expr like '%exam_prac%' then 'pass' else 'fail' end,
      'detail',coalesce(total_expr,'Generated total expression was not found.')),
    jsonb_build_object('key','legacy_results','label','Legacy grading records','status',case when legacy_rows=0 then 'pass' else 'warning' end,
      'detail',format('%s result(s) retain identifiable historical CA + Objective + Practical scoring.',legacy_rows)),
    jsonb_build_object('key','grading_review','label','Ambiguous grading records','status',case when review_rows=0 then 'pass' else 'warning' end,
      'detail',format('%s result(s) need staff review before a reliable total can be displayed.',review_rows)),
    jsonb_build_object('key','immutable_audit','label','Append-only audit trigger','status',case when immutable_audit then 'pass' else 'fail' end,
      'detail',case when immutable_audit then 'Audit UPDATE/DELETE trigger is installed.' else 'audit_log_immutable trigger is missing.' end),
    jsonb_build_object('key','communication_queue','label','Communication delivery queue','status',case when failed_comms=0 then 'pass' else 'warning' end,
      'detail',format('%s failed communication job(s).',failed_comms)),
    jsonb_build_object('key','document_queue','label','Institutional document jobs','status',case when failed_documents=0 then 'pass' else 'warning' end,
      'detail',format('%s failed document job(s).',failed_documents))
  );
  select case when exists(select 1 from jsonb_array_elements(checks) as elem(value) where elem.value->>'status'='fail') then 'fail'
              when exists(select 1 from jsonb_array_elements(checks) as elem(value) where elem.value->>'status'='warning') then 'warning'
              else 'ready' end into overall;
  select jsonb_build_object('generated_at',now(),'overall_status',overall,'checks',checks,
    'metrics',jsonb_build_object('applications',(select count(*) from public.applications),
      'profiles',(select count(*) from public.profiles),'results',(select count(*) from public.exam_results),
      'legacy_results',legacy_rows,'grading_review',review_rows,'unpublished_results',(select count(*) from public.exam_results where published_at is null),
      'locked_results',(select count(*) from public.exam_results where locked_at is not null),
      'communication_failed',failed_comms,'document_failed',failed_documents))
  into result_payload;
  return result_payload;
end $function$;

CREATE OR REPLACE FUNCTION public.system_audit_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  checks jsonb;
  output jsonb;
  missing_rls text[];
  unsafe_definers text[];
  public_execute_definers text[];
  missing_constraints text[];
  missing_courses text[];
  catalog_mismatches bigint;
  applications_without_profile bigint;
  profile_fk_ok boolean;
  assessment_ordinal_ok boolean;
  assignment_ordinal_ok boolean;
  student_result_privacy_ok boolean;
  audit_immutable_ok boolean;
  settlement_permissions_ok boolean;
  worker_permissions_ok boolean;
  notification_emit_permissions_ok boolean;
  notification_helper_permissions_ok boolean;
  student_id_permissions_ok boolean;
  application_rpc_permissions_ok boolean;
  storage_policies_ok boolean;
  course_count bigint;
  catalog_total bigint;
  needs_review_count bigint;
  overall text;
begin
  if not has_role('administrator','academic') then
    raise exception 'Administrator or Academic Coordinator access required';
  end if;

  select coalesce(array_agg(req.name order by req.name), array[]::text[])
    into missing_rls
  from (values
    ('profiles'),('applications'),('application_courses'),('payments'),('staff'),
    ('submissions'),('exam_results'),('assessment_attempts'),('student_notifications'),
    ('student_documents'),('document_jobs'),('communication_outbox'),('audit_log'),
    ('intakes'),('courses'),('packages'),('intake_counters'),('lecturers'),('lecturer_courses'),
    ('lectures'),('assignments'),('exams'),('student_feedback'),('course_additions'),('deferments'),
    ('role_permissions'),('payment_providers'),('site_settings'),('access_codes'),('payment_attempts'),
    ('application_state_history'),('notification_templates'),('notification_events'),
    ('document_templates'),('communication_preferences'),('document_template_versions'),
    ('legacy_exam_results_archive')
  ) as req(name)
  left join pg_class c on c.relname=req.name and c.relnamespace='public'::regnamespace
  where c.oid is null or not c.relrowsecurity;

  select coalesce(array_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' order by p.proname), array[]::text[])
    into unsafe_definers
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef
    and not exists (
      select 1 from unnest(coalesce(p.proconfig,array[]::text[])) as cfg(setting)
      where replace(lower(cfg.setting),' ','')='search_path=public,pg_temp'
    );

  select coalesce(array_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' order by p.proname), array[]::text[])
    into public_execute_definers
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prosecdef
    and exists (
      select 1
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
      where acl.grantee in (0,(select oid from pg_roles where rolname='anon')) and acl.privilege_type='EXECUTE'
    );

  select coalesce(array_agg(expected.name order by expected.name),array[]::text[])
    into missing_constraints
  from (values
    ('exam_results_attendance_check'),('exam_results_ca_30_check'),
    ('exam_results_exams_30_check'),('exam_results_grading_model_check')
  ) as expected(name)
  where not exists (
    select 1 from pg_constraint c
    where c.conrelid='public.exam_results'::regclass
      and c.conname=expected.name and c.contype='c' and c.convalidated
  );

  with expected(code,name,category,fee_ngn,is_active) as (
    values
      ('ACAD1','AutoCAD','Beginner',20000,true),('ACAD2','AutoCAD','Intermediate',30000,true),('ACAD3','AutoCAD','Professional',60000,true),
      ('GRD1','Graphic Design','Beginner',20000,true),('GRD2','Graphic Design','Intermediate',30000,true),('GRD3','Graphic Design','Professional',60000,true),
      ('LSF1','Lumion/Animation','Beginner',20000,true),('LSF2','Lumion/Animation','Intermediate',30000,true),('LSF3','Lumion/Animation','Professional',60000,true),
      ('PLN1','ArchiCAD','Beginner',20000,true),('PLN2','ArchiCAD','Intermediate',30000,true),('PLN3','ArchiCAD','Professional',60000,true),
      ('RVT1','Revit','Beginner',20000,true),('RVT2','Revit','Intermediate',30000,true),('RVT3','Revit','Professional',60000,true),
      ('SKT1','SketchUp','Beginner',20000,true),('SKT2','SketchUp','Intermediate',30000,true),('SKT3','SketchUp','Professional',60000,true)
  )
  select coalesce(array_agg(e.code order by e.code),array[]::text[])
    into missing_courses
  from expected e left join public.courses c on c.code=e.code
  where c.code is null;

  with expected(code,name,category,fee_ngn,is_active) as (
    values
      ('ACAD1','AutoCAD','Beginner',20000,true),('ACAD2','AutoCAD','Intermediate',30000,true),('ACAD3','AutoCAD','Professional',60000,true),
      ('GRD1','Graphic Design','Beginner',20000,true),('GRD2','Graphic Design','Intermediate',30000,true),('GRD3','Graphic Design','Professional',60000,true),
      ('LSF1','Lumion/Animation','Beginner',20000,true),('LSF2','Lumion/Animation','Intermediate',30000,true),('LSF3','Lumion/Animation','Professional',60000,true),
      ('PLN1','ArchiCAD','Beginner',20000,true),('PLN2','ArchiCAD','Intermediate',30000,true),('PLN3','ArchiCAD','Professional',60000,true),
      ('RVT1','Revit','Beginner',20000,true),('RVT2','Revit','Intermediate',30000,true),('RVT3','Revit','Professional',60000,true),
      ('SKT1','SketchUp','Beginner',20000,true),('SKT2','SketchUp','Intermediate',30000,true),('SKT3','SketchUp','Professional',60000,true)
  )
  select count(*) into catalog_mismatches
  from expected e join public.courses c on c.code=e.code
  where c.name is distinct from e.name or c.category is distinct from e.category
     or c.fee_ngn is distinct from e.fee_ngn or c.is_active is distinct from e.is_active;

  select exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    where c.conrelid='public.applications'::regclass
      and c.confrelid='public.profiles'::regclass and c.contype='f'
      and array_length(c.conkey,1)=1 and a.attname='user_id' and c.convalidated
  ) into profile_fk_ok;
  select count(*) into applications_without_profile
  from public.applications a left join public.profiles p on p.id=a.user_id where p.id is null;

  select case when to_regprocedure('public.submit_assessment(uuid,jsonb)') is null then false
    else position('qi.question_ordinal' in pg_get_functiondef(to_regprocedure('public.submit_assessment(uuid,jsonb)')))>0 end
    into assessment_ordinal_ok;
  select case when to_regprocedure('public.submit_assignment(uuid,uuid,text,text)') is null then false
    else position('qi.question_ordinal' in pg_get_functiondef(to_regprocedure('public.submit_assignment(uuid,uuid,text,text)')))>0 end
    into assignment_ordinal_ok;
  select case
    when to_regprocedure('public.portal_data()') is null
      or to_regprocedure('public.student_academic_record(uuid)') is null
      or to_regprocedure('public.published_student_results(uuid)') is null then false
    else position('er.published_at is not null and er.grading_model <> '||quote_literal('needs_review') in pg_get_functiondef(to_regprocedure('public.portal_data()')))>0
      and position('when er.grading_model='||quote_literal('needs_review') in pg_get_functiondef(to_regprocedure('public.student_academic_record(uuid)')))>0
      and position('review_required' in pg_get_functiondef(to_regprocedure('public.published_student_results(uuid)')))>0
  end into student_result_privacy_ok;
  select exists(select 1 from pg_trigger where tgrelid='public.audit_log'::regclass and tgname='audit_log_immutable' and not tgisinternal)
    into audit_immutable_ok;
  select not coalesce(has_function_privilege('authenticated',to_regprocedure('public.record_verified_payment(uuid,text,text,integer,jsonb,text)'),'EXECUTE'),false)
     and not coalesce(has_function_privilege('anon',to_regprocedure('public.record_verified_payment(uuid,text,text,integer,jsonb,text)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('service_role',to_regprocedure('public.record_verified_payment(uuid,text,text,integer,jsonb,text)'),'EXECUTE'),false)
    into settlement_permissions_ok;

  select
    not coalesce(has_function_privilege('authenticated',to_regprocedure('public.claim_communication_jobs(text,integer)'),'EXECUTE'),false)
    and not coalesce(has_function_privilege('authenticated',to_regprocedure('public.complete_communication_job(bigint,text,text)'),'EXECUTE'),false)
    and not coalesce(has_function_privilege('authenticated',to_regprocedure('public.fail_communication_job(bigint,text,text)'),'EXECUTE'),false)
    and coalesce(has_function_privilege('service_role',to_regprocedure('public.claim_communication_jobs(text,integer)'),'EXECUTE'),false)
    and coalesce(has_function_privilege('service_role',to_regprocedure('public.complete_communication_job(bigint,text,text)'),'EXECUTE'),false)
    and coalesce(has_function_privilege('service_role',to_regprocedure('public.fail_communication_job(bigint,text,text)'),'EXECUTE'),false)
    into worker_permissions_ok;
  select not coalesce(has_function_privilege('authenticated',to_regprocedure('public.emit_student_notification(uuid,text,text,uuid,jsonb)'),'EXECUTE'),false)
     and not coalesce(has_function_privilege('anon',to_regprocedure('public.emit_student_notification(uuid,text,text,uuid,jsonb)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('service_role',to_regprocedure('public.emit_student_notification(uuid,text,text,uuid,jsonb)'),'EXECUTE'),false)
    into notification_emit_permissions_ok;
  select not coalesce(has_function_privilege('authenticated',to_regprocedure('public.notify_result_published(uuid)'),'EXECUTE'),false)
     and not coalesce(has_function_privilege('anon',to_regprocedure('public.notify_result_published(uuid)'),'EXECUTE'),false)
    into notification_helper_permissions_ok;
  select not coalesce(has_function_privilege('authenticated',to_regprocedure('public.next_student_id(uuid)'),'EXECUTE'),false)
     and not coalesce(has_function_privilege('anon',to_regprocedure('public.next_student_id(uuid)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('service_role',to_regprocedure('public.next_student_id(uuid)'),'EXECUTE'),false)
    into student_id_permissions_ok;
  select coalesce(has_function_privilege('authenticated',to_regprocedure('public.portal_data()'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.start_application(uuid)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.submit_application(uuid)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.tutor_roster()'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.admin_action_center()'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.has_role(text[])'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.my_lecturer_ids()'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.can_read(text)'),'EXECUTE'),false)
     and coalesce(has_function_privilege('authenticated',to_regprocedure('public.can_write(text)'),'EXECUTE'),false)
    into application_rpc_permissions_ok;
  select exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
                  and policyname='mat_read' and position('can_read_course_material' in coalesce(qual,''))>0)
     and exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
                  and policyname='sub_read' and position('can_read_submission_file' in coalesce(qual,''))>0)
    into storage_policies_ok;

  select count(*) into course_count from public.courses where code in
    ('ACAD1','ACAD2','ACAD3','GRD1','GRD2','GRD3','LSF1','LSF2','LSF3','PLN1','PLN2','PLN3','RVT1','RVT2','RVT3','SKT1','SKT2','SKT3');
  select count(*) into catalog_total from public.courses where is_active;
  select count(*) into needs_review_count from public.exam_results where grading_model='needs_review';

  checks := jsonb_build_array(
    jsonb_build_object('key','profiles_fk','label','Application/profile integrity','status',case when profile_fk_ok and applications_without_profile=0 then 'pass' else 'fail' end,
      'detail',format('Validated foreign key: %s; applications without profiles: %s.',profile_fk_ok,applications_without_profile)),
    jsonb_build_object('key','rls','label','Row-level security on sensitive tables','status',case when cardinality(missing_rls)=0 then 'pass' else 'fail' end,
      'detail',case when cardinality(missing_rls)=0 then 'All required sensitive tables have RLS enabled.' else 'Missing or disabled RLS: '||array_to_string(missing_rls,', ') end),
    jsonb_build_object('key','definer_search_path','label','Security-definer function search paths','status',case when cardinality(unsafe_definers)=0 then 'pass' else 'fail' end,
      'detail',case when cardinality(unsafe_definers)=0 then 'All public security-definer functions declare a fixed search_path.' else 'Review: '||array_to_string(unsafe_definers,', ') end),
    jsonb_build_object('key','definer_public_execute','label','No PUBLIC/anonymous execution of security-definer RPCs','status',case when cardinality(public_execute_definers)=0 then 'pass' else 'fail' end,
      'detail',case when cardinality(public_execute_definers)=0 then 'No SECURITY DEFINER function remains executable by PUBLIC or anon.' else 'Review: '||array_to_string(public_execute_definers,', ') end),
    jsonb_build_object('key','result_constraints','label','Academic result constraints','status',case when cardinality(missing_constraints)=0 then 'pass' else 'fail' end,
      'detail',case when cardinality(missing_constraints)=0 then 'All score bounds and grading-model constraints exist and are validated.' else 'Missing/unvalidated: '||array_to_string(missing_constraints,', ') end),
    jsonb_build_object('key','assessment_ord','label','Assessment question indexing','status',case when coalesce(assessment_ordinal_ok,false) then 'pass' else 'fail' end,
      'detail',case when coalesce(assessment_ordinal_ok,false) then 'Exam answers use a qualified ordinality column.' else 'submit_assessment is missing or has an unqualified ordinality alias.' end),
    jsonb_build_object('key','assignment_ord','label','Assignment question indexing','status',case when coalesce(assignment_ordinal_ok,false) then 'pass' else 'fail' end,
      'detail',case when coalesce(assignment_ordinal_ok,false) then 'Assignment answers use a qualified ordinality column.' else 'submit_assignment is missing or has an unqualified ordinality alias.' end),
    jsonb_build_object('key','student_score_privacy','label','Student result publication controls','status',case when coalesce(student_result_privacy_ok,false) then 'pass' else 'fail' end,
      'detail',case when coalesce(student_result_privacy_ok,false) then 'Student RPCs suppress numeric data for unpublished and review-required grades.' else 'Review portal_data, student_academic_record and published_student_results.' end),
    jsonb_build_object('key','audit_immutability','label','Append-only audit history','status',case when audit_immutable_ok then 'pass' else 'fail' end,
      'detail',case when audit_immutable_ok then 'The immutable audit trigger is installed.' else 'audit_log_immutable trigger is missing.' end),
    jsonb_build_object('key','payment_permissions','label','Payment settlement function access','status',case when settlement_permissions_ok then 'pass' else 'fail' end,
      'detail',case when settlement_permissions_ok then 'Provider settlement is callable by service_role only, not anon/authenticated.' else 'Check execute grants on record_verified_payment.' end),
    jsonb_build_object('key','worker_permissions','label','Background worker privileges','status',case when worker_permissions_ok then 'pass' else 'fail' end,
      'detail',case when worker_permissions_ok then 'Communication queue primitives are service_role-only and reachable by the service worker.' else 'Authenticated users must not execute worker primitives; service_role must have execute grants.' end),
    jsonb_build_object('key','notification_emitter_permissions','label','System notification emission privileges','status',case when notification_emit_permissions_ok then 'pass' else 'fail' end,
      'detail',case when notification_emit_permissions_ok then 'Only server-side service_role can call the raw notification emitter.' else 'The arbitrary-recipient notification emitter is exposed or not service-enabled.' end),
    jsonb_build_object('key','notification_helper_permissions','label','Internal result notification helper','status',case when notification_helper_permissions_ok then 'pass' else 'fail' end,
      'detail',case when notification_helper_permissions_ok then 'The internal helper is not callable as an arbitrary browser RPC.' else 'Revoke direct browser execution and use publish_result().' end),
    jsonb_build_object('key','student_id_permissions','label','Student ID allocation privileges','status',case when student_id_permissions_ok then 'pass' else 'fail' end,
      'detail',case when student_id_permissions_ok then 'Student ID allocation is service-role only.' else 'The student ID allocator must not be executable by authenticated/anonymous browser roles.' end),
    jsonb_build_object('key','application_rpc_permissions','label','Authenticated RPC and RLS helper permissions','status',case when application_rpc_permissions_ok then 'pass' else 'fail' end,
      'detail',case when application_rpc_permissions_ok then 'Core student, tutor, admin and RLS helper functions have explicit authenticated grants after removal of implicit PUBLIC access.' else 'A required application RPC/RLS helper has lost its authenticated EXECUTE grant.' end),
    jsonb_build_object('key','storage_policies','label','Course material and submission file access','status',case when storage_policies_ok then 'pass' else 'fail' end,
      'detail',case when storage_policies_ok then 'Storage reads are restricted to enrolled students, the owning tutor, assigned teaching staff and authorized academic staff.' else 'Check the mat_read/sub_read Storage policies and their helper functions.' end),
    jsonb_build_object('key','course_catalog','label','Course catalog matches supplied CSV','status',case when cardinality(missing_courses)=0 and catalog_mismatches=0 and course_count=18 and catalog_total=18 then 'pass' else 'fail' end,
      'detail',format('%s/18 expected codes present; %s active catalog rows; %s code(s) missing; %s row(s) with mismatched name/category/fee/active state.',course_count,catalog_total,cardinality(missing_courses),catalog_mismatches)),
    jsonb_build_object('key','legacy_results','label','Legacy score source verification','status',case when needs_review_count=0 then 'pass' else 'warning' end,
      'detail',format('%s result(s) require source-backed Academic review before their numeric total can be shown.',needs_review_count))
  );
  select case when exists(select 1 from jsonb_array_elements(checks) as elem(value) where elem.value->>'status'='fail') then 'fail'
              when exists(select 1 from jsonb_array_elements(checks) as elem(value) where elem.value->>'status'='warning') then 'warning'
              else 'ready' end into overall;
  output := jsonb_build_object('generated_at',now(),'overall_status',overall,'checks',checks,
    'metrics',jsonb_build_object('required_course_codes_present',course_count,'active_course_catalog_rows',catalog_total,'course_catalog_mismatches',catalog_mismatches,
      'applications_without_profiles',applications_without_profile,'legacy_results_needing_review',needs_review_count,
      'tables_missing_rls',cardinality(missing_rls),'unsafe_security_definers',cardinality(unsafe_definers),'security_definers_public_or_anon_execute',cardinality(public_execute_definers)));
  return output;
end $function$;

CREATE OR REPLACE FUNCTION public.phase13_cutover_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  release jsonb;
  catalog jsonb;
  output jsonb;
  role_ok boolean;
  inactive_courses bigint := 0;
  active_courses bigint := 0;
begin
  if not has_role('administrator','academic') then
    raise exception 'Administrator or Academic Coordinator access required';
  end if;

  release := public.release_readiness_snapshot();

  select count(*) filter (where is_active),
         count(*) filter (where not is_active)
    into active_courses, inactive_courses
    from public.courses;

  catalog := jsonb_build_object(
    'active_courses', active_courses,
    'inactive_courses', inactive_courses,
    'authoritative_active_course_count', 18,
    'catalog_ready', active_courses = 18
  );

  select has_role('administrator','academic') into role_ok;

  output := jsonb_build_object(
    'generated_at', now(),
    'overall_status', case
      when coalesce(release->>'overall_status','fail')='fail' then 'fail'
      when coalesce((catalog->>'catalog_ready')::boolean,false)=false then 'warning'
      else 'ready'
    end,
    'checks', jsonb_build_object(
      'release_readiness', release,
      'catalog', catalog,
      'caller_authorized', role_ok
    ),
    'cutover_rule', 'Do not ship while overall_status=fail. Review warnings explicitly before production.'
  );

  return output;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_role_hidden_tabs(p_role text, p_hidden_tabs text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare tab_name text; actor_name text;
 allowed constant text[] := array[
    'admin.apps','admin.bulkImport','admin.payments','admin.enrolment','admin.deferments','admin.intakes',
    'admin.courses','admin.lecturers','admin.documents','admin.docTemplates','admin.media','admin.whatsapp',
    'admin.intelligence','admin.appQuestions','admin.records','admin.payset','admin.team','admin.perms','admin.site','admin.audit',
    'admin.health','admin.release','admin.archives','admin.recruitmentDeletion','admin.danger',
    'hr.vacancies','hr.applications','hr.activities','hr.email','hr.team','hr.roles','hr.invite','hr.audit','hr.health'];
begin
 if not public.is_admin() then raise exception 'Super administrator access required'; end if;
 if p_role is null or p_role='administrator' then raise exception 'Administrator navigation cannot be restricted'; end if;
 if p_hidden_tabs is null then raise exception 'Dashboard tab settings are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ahct_role_change:'||p_role,0));
 if not exists(select 1 from public.staff_roles where code=p_role) then raise exception 'Role not found'; end if;
 if exists(select 1 from unnest(p_hidden_tabs) t where t is null or not(t=any(allowed))) then raise exception 'Unknown dashboard tab'; end if;
 delete from public.role_dashboard_hidden_tabs where role=p_role;
 foreach tab_name in array p_hidden_tabs loop
   insert into public.role_dashboard_hidden_tabs(role,tab) values(p_role,tab_name) on conflict do nothing;
 end loop;
 select full_name into actor_name from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(actor_name,'Administrator'),'role_dashboard_tabs_changed',p_role,'Dashboard tab visibility updated');
end $function$;

-- "Application questions" and "Record keeping" can be hidden from a role like any other page.
delete from public.role_dashboard_hidden_tabs where tab='admin.sync';
alter table public.role_dashboard_hidden_tabs drop constraint if exists role_dashboard_hidden_tabs_tab_check;
alter table public.role_dashboard_hidden_tabs add constraint role_dashboard_hidden_tabs_tab_check check (tab in (
    'admin.apps','admin.bulkImport','admin.payments','admin.enrolment','admin.deferments','admin.intakes',
    'admin.courses','admin.lecturers','admin.documents','admin.docTemplates','admin.media','admin.whatsapp',
    'admin.intelligence','admin.appQuestions','admin.records','admin.payset','admin.team','admin.perms','admin.site','admin.audit',
    'admin.health','admin.release','admin.archives','admin.recruitmentDeletion','admin.danger',
    'hr.vacancies','hr.applications','hr.activities','hr.email','hr.team','hr.roles','hr.invite','hr.audit','hr.health'));

drop function if exists public.queue_sheet(), public.queue_staff_sheet(), public.admin_sync_status(), public.admin_resync_sheet(),
 public.claim_sheet_jobs(text,integer), public.complete_sheet_job(bigint,text), public.fail_sheet_job(bigint,text,integer),
 public.admin_sync_health(), public.sheet_reconciliation();
-- The queue held only record numbers and retry counts, never the records themselves.
drop table if exists public.sheet_outbox;
do $$ begin if exists(select 1 from cron.job where jobname='sheet-sync') then perform cron.unschedule('sheet-sync'); end if;
exception when others then raise notice 'No scheduled sheet-sync job to remove.'; end $$;
