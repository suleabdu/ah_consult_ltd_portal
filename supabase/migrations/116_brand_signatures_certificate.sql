-- V20.31: one brand on every document, staff signatures, the certificate of completion, a fuller result and a public check of printed codes.
--   * A member of staff draws or uploads a signature once. Approving something signs its document with that signature.
--   * A certificate needs complete passed results, the coordinator's review and the registrar's approval, like a transcript.
--   * Documents already issued are archived files and do not change.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. two rules an administrator can see and change ----------
create table public.portal_rules (
  id boolean primary key default true check (id),
  signatures_required boolean not null default true,
  calendar_required boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.portal_rules is 'signatures_required: approving needs the approver''s signature. calendar_required: academic work needs a published calendar period.';
insert into public.portal_rules default values;
alter table public.portal_rules enable row level security;
revoke all on public.portal_rules from public, anon, authenticated;
grant select on public.portal_rules to service_role;

create function public.portal_rules_get() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('signatures_required', signatures_required, 'calendar_required', calendar_required) from public.portal_rules $$;
create function public.portal_rule_save(p_rule text, p_on boolean, p_reason text) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can change this rule.'; end if;
  if p_rule not in ('signatures_required', 'calendar_required') or p_on is null then raise exception using errcode = '22023', message = 'Unknown rule.'; end if;
  if not p_on and char_length(trim(coalesce(p_reason, ''))) not between 10 and 300 then raise exception using errcode = '22023', message = 'Say why the rule is being turned off, in 10 to 300 characters.'; end if;
  execute format('update public.portal_rules set %I = $1, updated_by = auth.uid(), updated_at = now()', p_rule) using p_on;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'portal_rule_' || case when p_on then 'on' else 'off' end, p_rule, nullif(trim(coalesce(p_reason, '')), ''));
  return public.portal_rules_get();
end $$;

-- ---------- 2. signatures ----------
create table public.staff_signatures (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references auth.users(id) on delete set null,
  signer_name text not null,
  signer_title text not null,
  image text not null check (image ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(image) between 200 and 200000),
  method text not null check (method in ('drawn', 'uploaded')),
  created_at timestamptz not null default now(),
  retired_at timestamptz
);
comment on table public.staff_signatures is 'Private. A replaced signature is kept, retired, because documents signed with it still show it.';
create unique index staff_signatures_one_active on public.staff_signatures(staff_id) where retired_at is null;
alter table public.staff_signatures enable row level security;
revoke all on public.staff_signatures from public, anon, authenticated;
grant select on public.staff_signatures to service_role;

-- The active signature of one approved member of staff. Without one the approval stops, and the page offers to add it (hint = signature).
create function public.signature_needed(p_staff uuid default auth.uid()) returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s uuid;
begin
  select g.id into s from public.staff_signatures g join public.staff t on t.id = g.staff_id and t.status = 'approved' where g.staff_id = p_staff and g.retired_at is null;
  if s is null and p_staff is not null and (select signatures_required from public.portal_rules) then
    raise exception using errcode = 'P0001', hint = 'signature', message = 'Add your signature before you approve this. Open My signature, draw or upload it, then approve again.';
  end if;
  return s;
end $$;
revoke all on function public.signature_needed(uuid) from public, anon, authenticated;

create function public.signature_json(p_id uuid, p_when timestamptz default null) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('name', signer_name, 'title', signer_title, 'image', image, 'signed_at', p_when) from public.staff_signatures where id = p_id $$;
revoke all on function public.signature_json(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.signature_json(uuid, timestamptz) to service_role;

create function public.my_signature() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.staff%rowtype;
begin
  select * into s from public.staff where id = auth.uid() and status = 'approved';
  if not found then raise exception using errcode = '42501', message = 'A staff account is required.'; end if;
  return jsonb_build_object('required', (select signatures_required from public.portal_rules), 'name', s.full_name, 'title', coalesce((select name from public.staff_roles where code = s.role), initcap(replace(s.role, '_', ' '))),
    'signature', (select jsonb_build_object('image', image, 'method', method, 'created_at', created_at) from public.staff_signatures where staff_id = s.id and retired_at is null));
end $$;

create function public.my_signature_save(p_image text, p_method text) returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare s public.staff%rowtype; b bytea;
begin
  select * into s from public.staff where id = auth.uid() and status = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'A staff account is required.'; end if;
  if nullif(trim(coalesce(s.full_name, '')), '') is null then raise exception using errcode = '22023', message = 'Your staff account has no name yet. Ask an administrator to add it.'; end if;
  if p_method is null or p_method not in ('drawn', 'uploaded') then raise exception using errcode = '22023', message = 'Draw or upload your signature.'; end if;
  if p_image is null or p_image !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' or length(p_image) not between 200 and 200000 then raise exception using errcode = '22023', message = 'The signature picture could not be used. Draw it again, or upload a smaller picture.'; end if;
  begin b := decode(split_part(p_image, ',', 2), 'base64'); exception when others then b := null; end;
  if b is null or encode(substring(b from 1 for 8), 'hex') <> '89504e470d0a1a0a' then raise exception using errcode = '22023', message = 'The signature picture could not be used. Draw it again, or upload another picture.'; end if;
  update public.staff_signatures set retired_at = now() where staff_id = s.id and retired_at is null;
  insert into public.staff_signatures(staff_id, signer_name, signer_title, image, method) values (s.id, trim(s.full_name), coalesce((select name from public.staff_roles where code = s.role), initcap(replace(s.role, '_', ' '))), p_image, p_method);
  insert into public.audit_log(actor, actor_name, action, target, note) values (s.id, s.full_name, 'signature_saved', s.id::text, p_method);
  return public.my_signature();
end $$;

create function public.my_signature_remove() returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.staff where id = auth.uid() and status = 'approved') then raise exception using errcode = '42501', message = 'A staff account is required.'; end if;
  update public.staff_signatures set retired_at = now() where staff_id = auth.uid() and retired_at is null;
  if found then insert into public.audit_log(actor, actor_name, action, target) values (auth.uid(), public.staff_name_or(), 'signature_removed', auth.uid()::text); end if;
  return public.my_signature();
end $$;

-- Who can sign, for the administrator. It says who has a signature, never shows it.
create function public.signature_register() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can see this list.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', s.full_name, 'role', coalesce(r.name, s.role), 'code', s.role, 'signed', g.created_at) order by r.name, s.full_name)
    from public.staff s left join public.staff_roles r on r.code = s.role left join public.staff_signatures g on g.staff_id = s.id and g.retired_at is null
    where s.status = 'approved' and s.role in ('administrator', 'academic', 'exam_officer', 'registrar', 'finance')), '[]'::jsonb);
end $$;

-- Each approval keeps the signature it was made with.
alter table public.exam_results add column approved_signature uuid references public.staff_signatures(id);
alter table public.applications add column admission_signature uuid references public.staff_signatures(id);
alter table public.deferments add column decision_signature uuid references public.staff_signatures(id);
alter table public.payments add column approval_signature uuid references public.staff_signatures(id);

create function public.sign_on_approval() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare who uuid;
begin
  if tg_table_name = 'applications' then
    if new.admission_decision = 'approved' and old.admission_decision is distinct from 'approved' then new.admission_signature := public.signature_needed(coalesce(auth.uid(), new.reviewed_by));
    elsif new.admission_signature is distinct from old.admission_signature then new.admission_signature := old.admission_signature; end if;
  elsif tg_table_name = 'deferments' then
    if new.status = 'approved' and old.status is distinct from 'approved' then new.decision_signature := public.signature_needed(coalesce(auth.uid(), new.decided_by)); end if;
  elsif new.source = 'admin_manual' and new.verified_at is not null and new.approval_signature is null and (tg_op = 'INSERT' or old.verified_at is null) then
    begin who := coalesce(auth.uid(), (new.raw_event->>'approved_by')::uuid); exception when others then who := null; end;
    new.approval_signature := public.signature_needed(who);
  end if;
  return new;
end $$;
revoke all on function public.sign_on_approval() from public, anon, authenticated;
create trigger z_sign_admission before update of admission_decision, admission_signature on public.applications for each row execute function public.sign_on_approval();
create trigger z_sign_deferment before update of status on public.deferments for each row execute function public.sign_on_approval();
create trigger z_sign_payment before insert or update of verified_at, source on public.payments for each row execute function public.sign_on_approval();

select pg_temp.patch('public.results_approve(uuid[])', 'declare who text; n int;', 'declare who text; n int; sig uuid;');
select pg_temp.patch('public.results_approve(uuid[])', '  select full_name into who from public.staff where id = auth.uid();', '  sig := public.signature_needed();
  select full_name into who from public.staff where id = auth.uid();');
select pg_temp.patch('public.results_approve(uuid[])', 'approved_by = auth.uid(), returned_at = null', 'approved_by = auth.uid(), approved_signature = sig, returned_at = null');
select pg_temp.patch('public.exam_results_keep_approval()', 'new.approved_by := null;', 'new.approved_by := null; new.approved_signature := null;');
-- Results approved before signatures existed are signed by whoever publishes them.
select pg_temp.patch('public.publish_result(uuid)', '  update public.exam_results set published_at = now()', '  update public.exam_results set approved_signature = coalesce(approved_signature, public.signature_needed()), published_at = now()');

-- ---------- 3. grade letters ----------
-- A grade shows as a letter with its remark (A, Distinction). The administrator may set the letter; otherwise passes run A, B, C and a fail is F.
create function public.grading_letter(p_bands jsonb, p_name text) returns text language sql immutable set search_path = public, pg_temp as $$
  select coalesce(nullif(b->>'letter', ''), case when (b->>'pass')::boolean then chr(64 + least(n, 26)::int) when n = jsonb_array_length(p_bands) then 'F' else chr(64 + least(n, 26)::int) end)
  from jsonb_array_elements(p_bands) with ordinality as t(b, n) where b->>'name' = p_name limit 1 $$;
do $$ declare f text := 'public.grading_save(jsonb,boolean)'; begin
  perform pg_temp.patch(f, 'clean := clean || jsonb_build_object(''name'', nm, ''min'', last_min, ''pass'', still);', 'if coalesce(x->>''letter'', '''') !~ ''^([A-Za-z][A-Za-z0-9+-]{0,2})?$'' then bad := format(''The letter for “%s” can have up to 3 characters, such as A, B+ or F9.'', nm); exit; end if;
      clean := clean || (jsonb_build_object(''name'', nm, ''min'', last_min, ''pass'', still) || case when coalesce(x->>''letter'', '''') <> '''' then jsonb_build_object(''letter'', upper(x->>''letter'')) else ''{}''::jsonb end);');
end $$;

-- ---------- 4. the student's full result ----------
do $$ declare f text := 'public.my_full_result()'; begin
  perform pg_temp.patch(f, 'e.grading_model, e.scheme_id,' || chr(10), 'e.grading_model, e.scheme_id, e.approved_signature, e.approved_at,' || chr(10));
  perform pg_temp.patch(f, '''student'', jsonb_build_object(''name'', who,', '''signatory'', (select public.signature_json(e.approved_signature, e.approved_at) from public.exam_results e join public.application_courses ac on ac.application_id = e.application_id and ac.course_code = e.course_code and not coalesce(ac.deferred, false)
        where e.application_id = a.id and e.approved_signature is not null order by e.approved_at desc nulls last limit 1),
    ''student'', jsonb_build_object(''name'', who, ''gender'', nullif(a.form_data->>''gender'', ''''), ''dob'', nullif(a.form_data->>''dob'', ''''), ''passport_path'', a.passport_path,');
end $$;

-- ---------- 5. certificate of completion ----------
create table public.certificate_settings (
  id boolean primary key default true check (id),
  display_name text not null default 'AH Student''s Hub.' check (char_length(btrim(display_name)) between 2 and 40),
  heading text not null default 'Certificate of Completion' check (char_length(btrim(heading)) between 5 and 60),
  intro text not null default 'this is to certify that' check (char_length(btrim(intro)) between 3 and 80),
  body_text text not null default '{{student_id}} has successfully completed the {{courses}} {{course_word}}, at AH Student''s Hub six weeks CAD program.' check (char_length(btrim(body_text)) between 20 and 400),
  signatory_title text not null default 'Academy Coordinator' check (char_length(btrim(signatory_title)) between 2 and 60),
  show_seal boolean not null default true,
  show_partner boolean not null default true,
  seal_image text check (seal_image ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(seal_image) <= 700000),
  partner_image text check (partner_image ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(partner_image) <= 700000),
  revision integer not null default 1,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.certificate_settings default values;
alter table public.certificate_settings enable row level security;
revoke all on public.certificate_settings from public, anon, authenticated;
grant select on public.certificate_settings to service_role;

create function public.certificate_settings_get() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can see the certificate settings.'; end if;
  return (select to_jsonb(c) - 'id' - 'updated_by' from public.certificate_settings c);
end $$;
create function public.certificate_settings_save(p jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare k text; bad text;
begin
  if not public.has_role('administrator') then raise exception using errcode = '42501', message = 'Only an administrator can change the certificate.'; end if;
  foreach k in array array['display_name', 'heading', 'intro', 'body_text', 'signatory_title'] loop
    if btrim(coalesce(p->>k, '')) = '' then raise exception using errcode = '22023', message = 'Fill in every line of the certificate wording.'; end if;
  end loop;
  select string_agg(distinct m[1], ', ') into bad from regexp_matches(p->>'body_text', '\{\{\s*([^}]*?)\s*\}\}', 'g') m where m[1] not in ('student_id', 'student_name', 'courses', 'course_word', 'intake', 'issue_date');
  if bad is not null then raise exception using errcode = '22023', message = 'The wording uses a field that does not exist: ' || bad || '.'; end if;
  begin
    update public.certificate_settings set display_name = btrim(p->>'display_name'), heading = btrim(p->>'heading'), intro = btrim(p->>'intro'), body_text = btrim(p->>'body_text'), signatory_title = btrim(p->>'signatory_title'),
      show_seal = coalesce((p->>'show_seal')::boolean, show_seal), show_partner = coalesce((p->>'show_partner')::boolean, show_partner),
      seal_image = case when p ? 'seal_image' then p->>'seal_image' else seal_image end, partner_image = case when p ? 'partner_image' then p->>'partner_image' else partner_image end,
      revision = revision + 1, updated_by = auth.uid(), updated_at = now();
  exception when check_violation then raise exception using errcode = '22023', message = 'A line is too long or too short, or a picture is not a PNG of up to 500 KB.'; end;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'certificate_settings_saved', 'certificate', 'New certificates only; issued ones are not changed');
  return public.certificate_settings_get();
end $$;

alter table public.document_issuance_reviews drop constraint if exists document_issuance_reviews_document_key_check;
alter table public.document_issuance_reviews add constraint document_issuance_reviews_document_key_check check (document_key in ('academic_transcript', 'result_statement', 'certificate')),
  add column academic_signature uuid references public.staff_signatures(id), add column registrar_signature uuid references public.staff_signatures(id);
grant select on public.document_issuance_reviews to service_role;

do $$ declare f text := 'public.ahct_academic_document_eligibility(uuid,text)'; begin
  perform pg_temp.patch(f, ' if p_key=''certificate'' then
   return jsonb_build_object(''eligible'',false,''reason'',''Certificate awards remain on hold until AHCT approves a versioned programme-completion and award policy'');
 end if;
', '');
  perform pg_temp.patch(f, ' return jsonb_build_object(''eligible'',true,', ' if p_key=''certificate'' then
   if total_courses=0 or reviewed_courses<total_courses then
     return jsonb_build_object(''eligible'',false,''reason'',''A certificate needs published results for every course the student is on'',''required_courses'',total_courses,''published_courses'',reviewed_courses);
   end if;
   if exists(select 1 from public.application_courses ac join public.exam_results r on r.application_id=ac.application_id and r.course_code=ac.course_code
       join public.grading_schemes g on g.id=r.scheme_id cross join lateral jsonb_array_elements(g.bands) b
     where ac.application_id=p_application and coalesce(ac.deferred,false)=false and b->>''name''=r.band and not coalesce((b->>''pass'')::boolean,false)) then
     return jsonb_build_object(''eligible'',false,''reason'',''A certificate needs a pass in every course'',''required_courses'',total_courses,''published_courses'',reviewed_courses);
   end if;
 end if;
 return jsonb_build_object(''eligible'',true,');
  f := 'public.ahct_review_document_issuance(uuid,text,text)';
  perform pg_temp.patch(f, 'p_key not in (''academic_transcript'',''result_statement'')', 'p_key not in (''academic_transcript'',''result_statement'',''certificate'')');
  perform pg_temp.patch(f, 'academic_review_at,review_note,approved_snapshot)', 'academic_review_at,review_note,approved_snapshot,academic_signature)');
  perform pg_temp.patch(f, 'now(),trim(p_note),verdict)', 'now(),trim(p_note),verdict,public.signature_needed())');
  perform pg_temp.patch(f, 'registrar_approval_by=null,registrar_approval_at=null,review_note', 'academic_signature=excluded.academic_signature,registrar_signature=null,registrar_approval_by=null,registrar_approval_at=null,review_note');
  perform pg_temp.patch(f, 'registrar_approval_by=who,registrar_approval_at=now(),', 'registrar_approval_by=who,registrar_approval_at=now(),registrar_signature=public.signature_needed(),');
  perform pg_temp.patch('public.ahct_invalidate_academic_issuance_review()', 'registrar_approval_by=null,registrar_approval_at=null,', 'registrar_approval_by=null,registrar_approval_at=null,academic_signature=null,registrar_signature=null,');
end $$;

create function public.admin_issue_certificates(p_applications uuid[]) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare aid uuid; a public.applications%rowtype; review public.document_issuance_reviews%rowtype; v jsonb; ok jsonb := '[]'; skipped jsonb := '[]';
begin
  if auth.uid() is null or not public.has_role('registrar') then raise exception using errcode = '42501', message = 'The registrar issues certificates.'; end if;
  if p_applications is null or cardinality(p_applications) not between 1 and 50 then raise exception using errcode = '22023', message = 'Choose 1 to 50 students.'; end if;
  foreach aid in array p_applications loop
    select * into a from public.applications where id = aid;
    select * into review from public.document_issuance_reviews where application_id = aid and document_key = 'certificate';
    v := public.ahct_academic_document_eligibility(aid, 'certificate');
    if a.id is null or review.registrar_approval_at is null or (v->>'eligible')::boolean is distinct from true then
      skipped := skipped || jsonb_build_object('id', aid, 'reason', case when (v->>'eligible')::boolean then 'The coordinator''s review and the registrar''s approval are needed first' else v->>'reason' end);
    else
      insert into public.student_documents(user_id, application_id, title, document_type, status, document_key, issued_at, metadata)
        values (a.user_id, a.id, 'Certificate of Completion', 'certificate', 'available', 'certificate', now(), jsonb_build_object('issuance_review', true))
        on conflict (user_id, document_key) where document_key is not null do update set status = 'available', application_id = excluded.application_id, issued_at = excluded.issued_at, metadata = excluded.metadata
        where not (public.student_documents.metadata ? 'pdf_path');
      insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'certificate_issued', coalesce(a.student_id, aid::text), 'approved certificate of completion');
      ok := ok || to_jsonb(aid);
    end if;
  end loop;
  return jsonb_build_object('issued', ok, 'skipped', skipped);
end $$;

-- ---------- 6. checking the code printed on a document ----------
-- The QR code on a result or document opens /verify-document with its reference. Only the holder of the paper knows the reference.
create index applications_result_reference_idx on public.applications (upper(left(replace(id::text, '-', ''), 10)));
create function public.short_name(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select string_agg(case when n = 1 then w else upper(left(w, 1)) || '.' end, ' ' order by n) from regexp_split_to_table(btrim(coalesce(p, '')), '\s+') with ordinality t(w, n) $$;
create function public.verify_document_code(p_code text) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c text := upper(btrim(coalesce(p_code, ''))); a public.applications%rowtype; d public.student_documents%rowtype; nm text; rows jsonb; avg_ numeric; rules int; org text;
begin
  select letterhead_name into org from public.institution_document_identity where id;
  if c ~ '^AHR-[0-9A-F]{10}$' then
    select * into a from public.applications where upper(left(replace(id::text, '-', ''), 10)) = right(c, 10);
    if a.id is null or a.admission_decision is distinct from 'approved' or not public.application_results_ready(a.id) then return jsonb_build_object('valid', false); end if;
  elsif c ~ '^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$' then
    select * into d from public.student_documents where id = c::uuid;
    if d.id is null or d.status <> 'available' or not (coalesce(d.metadata, '{}') ? 'pdf_path') then return jsonb_build_object('valid', false); end if;
    if exists (select 1 from public.payments where id::text = d.metadata->>'payment_id' and is_test) then return jsonb_build_object('valid', false, 'reason', 'This receipt belongs to a test payment. It is not proof of payment.'); end if;
    select * into a from public.applications where id = d.application_id;
  else return jsonb_build_object('valid', false); end if;
  nm := public.short_name(coalesce(nullif(btrim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), ''), (select full_name from public.profiles where id = coalesce(a.user_id, d.user_id))));
  if d.id is null or d.document_key in ('certificate', 'academic_transcript', 'result_statement') then
    select jsonb_agg(jsonb_build_object('course', k.name, 'code', k.code, 'score', r.total, 'grade', public.grading_letter(g.bands, r.band), 'remark', r.band) order by k.name), round(avg(r.total), 1), max(r.scheme_id) into rows, avg_, rules
      from public.exam_results r join public.application_courses ac on ac.application_id = r.application_id and ac.course_code = r.course_code and not coalesce(ac.deferred, false)
      join public.courses k on k.code = r.course_code join public.grading_schemes g on g.id = r.scheme_id where r.application_id = a.id and r.published_at is not null and r.grading_model <> 'needs_review';
  end if;
  return jsonb_strip_nulls(jsonb_build_object('valid', true, 'institution', org, 'kind', case when d.id is null then 'Student result' else d.title end, 'reference', c, 'name', nm, 'student_id', a.student_id, 'courses', rows,
    'average', avg_, 'overall', public.grading_band(rules, avg_), 'issued_at', case when d.id is null then (select max(published_at) from public.exam_results where application_id = a.id) else d.issued_at end));
end $$;

revoke all on function public.portal_rules_get(), public.portal_rule_save(text, boolean, text), public.my_signature(), public.my_signature_save(text, text), public.my_signature_remove(), public.signature_register(), public.certificate_settings_get(), public.certificate_settings_save(jsonb),
  public.admin_issue_certificates(uuid[]), public.verify_document_code(text), public.grading_letter(jsonb, text), public.short_name(text) from public, anon;
grant execute on function public.portal_rules_get(), public.portal_rule_save(text, boolean, text), public.my_signature(), public.my_signature_save(text, text), public.my_signature_remove(), public.signature_register(), public.certificate_settings_get(), public.certificate_settings_save(jsonb),
  public.admin_issue_certificates(uuid[]), public.grading_letter(jsonb, text) to authenticated;
grant execute on function public.verify_document_code(text) to anon, authenticated;
grant execute on function public.grading_letter(jsonb, text), public.portal_rules_get() to service_role;

-- ---------- 7. the new letterhead ----------
-- The earlier letterhead stays in Document designer as a saved style, so an administrator can go back to it.
insert into public.institution_document_identity_profiles(label, organisation_name, organisation_tagline, postal_address, phone, email, website, header_alignment, stationery_style, accent_color, show_watermark, logo_path, logo_mime, letterhead_name, is_default, status, updated_by)
  select 'Letterhead before the 2026 brand', organisation_name, organisation_tagline, postal_address, phone, email, website, header_alignment, stationery_style, accent_color, show_watermark, logo_path, logo_mime, letterhead_name, false, 'draft', updated_by
  from public.institution_document_identity where id and updated_by is not null;
alter table public.institution_document_identity alter column letterhead_name set default 'AH Student Hub', alter column organisation_tagline set default 'A center for expert-driven solutions.';
alter table public.institution_document_identity_profiles alter column letterhead_name set default 'AH Student Hub';
update public.institution_document_identity set letterhead_name = 'AH Student Hub', organisation_tagline = 'A center for expert-driven solutions.', logo_path = null, logo_mime = null, accent_color = 'brand_orange', revision = revision + 1, updated_at = now() where id;
update public.institution_document_identity_profiles set letterhead_name = 'AH Student Hub', organisation_tagline = 'A center for expert-driven solutions.', logo_path = null, logo_mime = null, accent_color = 'brand_orange', revision = revision + 1, updated_at = now() where is_default;
