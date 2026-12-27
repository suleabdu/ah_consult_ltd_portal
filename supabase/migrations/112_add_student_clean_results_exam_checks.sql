-- V20.27: staff add a student or a course directly, with the payment stated; uploaded marks are tidied and only real problems
-- are refused; exam candidates must be admitted students of the course; files, photos and office notes are better protected.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. fees: what each admitted student paid, was excused from, or still owes ----------
create table if not exists public.fee_waivers(
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  amount_ngn integer not null check (amount_ngn > 0),
  course_code text, reason text not null check (length(trim(reason)) >= 5),
  created_at timestamptz not null default now(), created_by uuid, created_by_name text);
create index if not exists fee_waivers_application on public.fee_waivers(application_id);
alter table public.fee_waivers enable row level security;
revoke all on public.fee_waivers from public, anon, authenticated;
grant select on public.fee_waivers to authenticated;
drop policy if exists staff_read on public.fee_waivers;
create policy staff_read on public.fee_waivers for select to authenticated using (public.can_read('payments') or public.can_read('applications'));

-- Test money and payments for courses that were refused do not settle a fee.
create or replace function public.fee_balance(p_application uuid)
returns table(due bigint, paid bigint, waived bigint, owed bigint) language sql stable security definer set search_path = public, pg_temp as $$
  select d, p, w, greatest(d - p - w, 0) from (select
    (select coalesce(a.total_ngn, 0)::bigint from public.applications a where a.id = p_application) d,
    (select coalesce(sum(x.paid_ngn), 0)::bigint from public.payments x where x.application_id = p_application and public.payment_kind(x) = 'real'
       and not exists (select 1 from public.course_additions c where c.payment_id = x.id and c.status <> 'approved')) p,
    (select coalesce(sum(f.amount_ngn), 0)::bigint from public.fee_waivers f where f.application_id = p_application) w) z $$;
revoke all on function public.fee_balance(uuid) from public, anon, authenticated;

create or replace function public.fees_owed()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not (public.can_read('payments') or public.can_read('applications')) then raise exception using errcode = '42501', message = 'Your role cannot see fees.'; end if;
  return coalesce((select jsonb_agg(x order by x.owed desc, x.name) from (
    select a.id application_id, a.student_id, coalesce(nullif(trim(concat_ws(' ', a.form_data->>'firstName', a.form_data->>'surname')), ''), p.full_name, 'Student') name, p.email, i.label intake,
      (select string_agg(coalesce(c.name, ac.course_code), ', ' order by ac.course_code) from public.application_courses ac left join public.courses c on c.code = ac.course_code where ac.application_id = a.id) courses,
      b.due, b.paid, b.waived, b.owed,
      exists (select 1 from public.payments t where t.application_id = a.id and t.is_test) has_test
    from public.applications a join public.profiles p on p.id = a.user_id left join public.intakes i on i.id = a.intake_id cross join lateral public.fee_balance(a.id) b
    where a.admission_decision = 'approved' and a.status not in ('expired', 'rejected') and a.admin_archived_at is null and b.owed > 0) x), '[]'::jsonb);
end $$;
revoke all on function public.fees_owed() from public, anon;
grant execute on function public.fees_owed() to authenticated;

-- One rule for every way staff record money: Paid needs a reference that was never used, Waived needs a reason.
create or replace function public.office_fee(p_application uuid, p_amount integer, p_payment jsonb, p_course text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare st text := coalesce(p_payment->>'state', ''); ref text := upper(regexp_replace(coalesce(p_payment->>'reference', ''), '\s+', '', 'g')); why text := trim(coalesce(p_payment->>'reason', '')); pid uuid;
begin
  if st not in ('paid', 'waived', 'owes') then raise exception using errcode = '22023', message = 'Choose Paid, Waived or Owes.'; end if;
  if st = 'owes' or coalesce(p_amount, 0) <= 0 then return null; end if;
  if not public.can_write('payments') then raise exception using errcode = '42501', message = 'Your role cannot record or waive a payment. Choose Owes, and Finance will complete it.'; end if;
  if st = 'waived' then
    if length(why) < 5 then raise exception using errcode = '22023', message = 'Say why the fee is waived (at least 5 characters).'; end if;
    insert into public.fee_waivers(application_id, amount_ngn, course_code, reason, created_by, created_by_name) values (p_application, p_amount, p_course, left(why, 500), auth.uid(), public.staff_name_or());
    return null;
  end if;
  if ref !~ '^[A-Z0-9][A-Z0-9/_.-]{2,63}$' then raise exception using errcode = '22023', message = 'Enter the payment reference from the bank or receipt (letters and numbers, at least 3).'; end if;
  perform pg_advisory_xact_lock(hashtextextended('office_fee:' || ref, 0));
  if exists (select 1 from public.payments where upper(reference) in (ref, 'OFFICE-' || ref, 'MANUAL-' || ref) or upper(provider_transaction_id) = ref) then
    raise exception using errcode = '23505', message = 'This payment reference has already been used. Check it on the Payments page.'; end if;
  insert into public.payments(application_id, reference, expected_ngn, paid_ngn, provider, source, provider_transaction_id, raw_event, paid_at, verified_at)
    values (p_application, 'OFFICE-' || ref, p_amount, p_amount, 'manual', 'admin_manual', 'OFFICE-' || ref,
      jsonb_strip_nulls(jsonb_build_object('source', 'admin', 'approved_by', auth.uid(), 'method', 'office', 'course', p_course, 'review_note', nullif(left(why, 500), ''))), now(), now()) returning id into pid;
  update public.applications set paid_at = coalesce(paid_at, now()), payment_review = 'approved' where id = p_application;
  return pid;
end $$;
revoke all on function public.office_fee(uuid, integer, jsonb, text) from public, anon, authenticated;

create or replace function public.admin_settle_fee(p_application uuid, p_amount integer, p_payment jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; left_ bigint; st text := p_payment->>'state';
begin
  if not public.can_write('payments') then raise exception using errcode = '42501', message = 'Your role cannot record payments.'; end if;
  select * into a from public.applications where id = p_application for update;
  if not found or a.admission_decision <> 'approved' then raise exception using errcode = '22023', message = 'This is not an admitted student.'; end if;
  if st is null or st not in ('paid', 'waived') then raise exception using errcode = '22023', message = 'Choose Paid or Waived.'; end if;
  select owed into left_ from public.fee_balance(p_application);
  if left_ <= 0 then raise exception using errcode = '22023', message = 'This student owes nothing now. Refresh the page.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > left_ then raise exception using errcode = '22023', message = 'Enter an amount from 1 to ' || to_char(left_, 'FM999,999,999') || '.'; end if;
  perform public.office_fee(p_application, p_amount, p_payment);
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'fee_' || st, coalesce(a.student_id, a.id::text),
    format('NGN %s; %s', p_amount, case st when 'paid' then 'reference ' || (p_payment->>'reference') else 'reason: ' || (p_payment->>'reason') end));
  return (select to_jsonb(b) from public.fee_balance(p_application) b);
end $$;
revoke all on function public.admin_settle_fee(uuid, integer, jsonb) from public, anon;
grant execute on function public.admin_settle_fee(uuid, integer, jsonb) to authenticated;

-- ---------- 2. add one student ----------
-- Called by admin-bulk-import (add_student) after the duplicate check; everything here is saved together or not at all.
create or replace function public.office_add_student(p_actor uuid, p_user uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare f text := trim(regexp_replace(coalesce(p_data->>'first_name', ''), '\s+', ' ', 'g')); l text := trim(regexp_replace(coalesce(p_data->>'surname', ''), '\s+', ' ', 'g'));
  em text := lower(trim(coalesce(p_data->>'email', ''))); ph text := nullif(trim(coalesce(p_data->>'phone', '')), ''); codes text[]; bad text; total int; app uuid; sid text; who text; admit boolean := coalesce(p_data->>'admit', '') = 'true'; st text := p_data->'payment'->>'state';
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not coalesce(public.has_role('administrator', 'registrar') and public.can_write('applications'), false) then raise exception using errcode = '42501', message = 'Only an administrator or registrar can add students.'; end if;
  if f = '' or l = '' then raise exception using errcode = '22023', message = 'Enter the first name and surname.'; end if;
  if not exists (select 1 from auth.users where id = p_user and lower(email) = em) then raise exception using errcode = '22023', message = 'The account does not match this email.'; end if;
  if exists (select 1 from public.staff where id = p_user or lower(email) = em) then raise exception using errcode = '22023', message = 'That email belongs to a staff account and cannot be registered as a student.'; end if;
  if exists (select 1 from public.applications where user_id = p_user and status not in ('rejected', 'expired')) then raise exception using errcode = '23505', message = 'This person already has an application or student record.'; end if;
  if not exists (select 1 from public.intakes where id::text = p_data->>'intake_id' and archived_at is null) then raise exception using errcode = '22023', message = 'Choose a start date.'; end if;
  select array_agg(distinct x) into codes from jsonb_array_elements_text(case when jsonb_typeof(p_data->'courses') = 'array' then p_data->'courses' else '[]' end) x;
  if codes is null then raise exception using errcode = '22023', message = 'Choose at least one course.'; end if;
  select string_agg(x, ', ') into bad from unnest(codes) x where not exists (select 1 from public.courses c where c.code = x and c.is_active and c.workflow_status = 'published');
  if bad is not null then raise exception using errcode = '22023', message = 'Not a published course: ' || bad || '.'; end if;
  select coalesce(sum(fee_ngn), 0) into total from public.courses where code = any(codes);
  who := public.staff_name_or();
  update public.profiles set full_name = coalesce(nullif(full_name, ''), f || ' ' || l), email = em, phone = coalesce(nullif(phone, ''), ph) where id = p_user;
  insert into public.applications(user_id, intake_id, status, total_ngn, submitted_at, form_data, idempotency_key)
    values (p_user, (p_data->>'intake_id')::uuid, 'submitted', total, now(), jsonb_strip_nulls(jsonb_build_object('firstName', f, 'surname', l, 'email', em, 'phone', ph,
      'dob', nullif(p_data->>'dob', ''), 'gender', nullif(p_data->>'gender', ''), 'source', 'internal_registration')), 'OFFICE-ADD-' || p_user || '-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')) returning id into app;
  insert into public.application_courses(application_id, course_code, fee_ngn) select app, code, fee_ngn from public.courses where code = any(codes);
  perform public.office_fee(app, total, p_data->'payment');
  insert into public.audit_log(actor, actor_name, action, target, note) values (p_actor, who, 'student.added_by_office', app::text,
    format('%s %s; courses %s; fee NGN %s: %s', f, l, array_to_string(codes, ', '), total, case st when 'paid' then 'paid, reference ' || (p_data->'payment'->>'reference') when 'waived' then 'waived, ' || (p_data->'payment'->>'reason') else 'owed' end)
    || coalesce('; confirmed after this warning: ' || nullif(p_data->>'warning', ''), ''));
  if admit then perform public.admin_set_admission(app, 'approved', null); end if;
  select student_id into sid from public.applications where id = app;
  return jsonb_build_object('application_id', app, 'student_id', sid, 'admitted', admit, 'total', total);
end $$;
revoke all on function public.office_add_student(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.office_add_student(uuid, uuid, jsonb) to service_role;

-- ---------- 3. add a course to an admitted student ----------
create or replace function public.admin_add_course(p_application uuid, p_course text, p_payment jsonb, p_save boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; c public.courses%rowtype; pkg public.packages%rowtype; r public.course_additions%rowtype; fee int; n int; pid uuid; covered boolean := false;
begin
  if not coalesce(public.has_role('administrator', 'registrar', 'academic'), false) then raise exception using errcode = '42501', message = 'Only an administrator, registrar or the Academic Coordinator can add a course.'; end if;
  select * into a from public.applications where id = p_application for update;
  if not found or a.admission_decision <> 'approved' then raise exception using errcode = '22023', message = 'Approve the admission first. Courses can then be added.'; end if;
  if a.admin_archived_at is not null then raise exception using errcode = '22023', message = 'This student record is archived. Restore it first.'; end if;
  if public.course_addition_block(a.id) is not null then raise exception using errcode = '22023', message = case when public.course_addition_block(a.id) like 'This programme has ended%' then 'This student''s programme has ended.' when public.course_addition_block(a.id) like 'This intake%' then 'This start date is closed. Reopen it before adding a course.' else 'This student record is closed.' end; end if;
  select * into c from public.courses where code = p_course and is_active and workflow_status = 'published';
  if not found then raise exception using errcode = '22023', message = 'Choose a published course.'; end if;
  if exists (select 1 from public.application_courses where application_id = a.id and course_code = c.code) then raise exception using errcode = '23505', message = 'The student is already on this course.'; end if;
  if exists (select 1 from public.course_additions where application_id = a.id and course_code = c.code and status in ('pending_payment', 'payment_claimed', 'approval_pending')) then
    raise exception using errcode = '23505', message = 'The student has already asked for this course. Decide it under Students, Course enrolment.'; end if;
  fee := coalesce(c.fee_ngn, 0);
  -- A full package covers one course from each category, up to its limit: the same rule as a student's own request.
  if a.package_code is not null and c.in_full_package then
    select * into pkg from public.packages where code = a.package_code;
    if found then
      select count(*) into n from public.application_courses where application_id = a.id and not coalesce(deferred, false);
      if (pkg.max_courses is null or n < pkg.max_courses) and not exists (select 1 from public.application_courses ac join public.courses e on e.code = ac.course_code where ac.application_id = a.id and e.category = c.category and not coalesce(ac.deferred, false)) then covered := true; fee := 0; end if;
    end if;
  end if;
  if not p_save then return jsonb_build_object('fee', fee, 'covered', covered); end if;
  pid := public.office_fee(a.id, fee, case when fee = 0 then '{"state":"owes"}'::jsonb else p_payment end, c.code);
  insert into public.course_additions(application_id, course_code, fee_ngn, status, note, payment_id, payment_confirmed_at, payment_confirmed_by, approval_requested_at, approved_at, approved_by)
    values (a.id, c.code, fee, 'approved', 'Added by the office.', pid, case when pid is not null then now() end, case when pid is not null then auth.uid() end, now(), now(), auth.uid()) returning * into r;
  insert into public.application_courses(application_id, course_code, fee_ngn) values (a.id, c.code, fee);
  update public.applications set total_ngn = coalesce(total_ngn, 0) + fee where id = a.id;
  perform public.ahct_queue_admission_update(r.id, a.id, c.code, auth.uid());
  insert into public.student_notifications(user_id, title, message, kind, action_url, metadata) values (a.user_id, 'A course was added for you', c.name || ' has been added to your programme. Your revised admission letter is in Documents.', 'success', 'portal#documents', jsonb_build_object('course_addition_id', r.id));
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'course_added_by_office', coalesce(a.student_id, a.id::text),
    format('%s; fee NGN %s: %s', c.code, fee, case when covered then 'covered by the package' when fee = 0 then 'free' when p_payment->>'state' = 'paid' then 'paid, reference ' || (p_payment->>'reference') when p_payment->>'state' = 'waived' then 'waived, ' || (p_payment->>'reason') else 'owed' end));
  return jsonb_build_object('fee', fee, 'covered', covered, 'id', r.id);
end $$;
revoke all on function public.admin_add_course(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.admin_add_course(uuid, text, jsonb, boolean) to authenticated;

-- ---------- 4. uploaded marks are tidied; only real problems are refused ----------
create or replace function public.text_tidy(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select trim(regexp_replace(regexp_replace(coalesce(p, ''), '[' || chr(8203) || chr(8204) || chr(8205) || chr(8288) || chr(65279) || chr(173) || ']', '', 'g'), '[' || chr(160) || chr(8239) || chr(8199) || '[:space:]]+', ' ', 'g')) $$;

-- { mark, empty, error, note }: note says what was changed, for example "17.5 → 18".
create or replace function public.mark_tidy(p text, p_top numeric, p_whole boolean) returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare raw text := public.text_tidy(p); v text := lower(raw); m text[]; q numeric; w numeric; top text := trim_scale(p_top)::text;
begin
  v := regexp_replace(v, '^''+', '');
  if v in ('', '-', '--', chr(8211), chr(8212), 'n/a', 'na', 'nil', 'none', 'absent', 'abs', 'ab') then return jsonb_strip_nulls(jsonb_build_object('empty', true, 'note', case when raw <> '' then '"' || left(raw, 20) || '" ' || chr(8594) || ' no mark' end)); end if;
  v := trim(regexp_replace(v, '\s*(marks?|points?|pts)[.]?$', ''));
  if v ~ '^\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}' then return jsonb_build_object('error', '"' || left(raw, 20) || '" looks like a date'); end if;
  if v like '%\%%' then return jsonb_build_object('error', '"' || left(raw, 20) || '" is a percentage'); end if;
  if v ~ '^-\s*[0-9]' then return jsonb_build_object('error', '"' || left(raw, 20) || '" is below 0'); end if;
  v := regexp_replace(v, '^(\d+),(\d{1,2})(\s*/.*)?$', '\1.\2\3');
  m := regexp_match(v, '^(\d{1,4}(?:[.]\d+)?)\s*(?:/|out of|of)\s*(\d{1,4}(?:[.]\d+)?)$');
  if m is not null then
    if m[2]::numeric <> p_top then return jsonb_build_object('error', '"' || left(raw, 20) || '" is not out of ' || top); end if;
    v := m[1];
  end if;
  if v !~ '^\d{1,4}([.]\d*)?$' then return jsonb_build_object('error', '"' || left(raw, 20) || '" is not a number'); end if;
  q := round(rtrim(v, '.')::numeric, 6);
  if q > p_top then return jsonb_build_object('error', trim_scale(q)::text || ' is above ' || top); end if;
  w := round(q, case when p_whole then 0 else 2 end);
  return jsonb_strip_nulls(jsonb_build_object('mark', trim_scale(w), 'note', case when raw !~ '^\d+([.]0+)?$' and raw <> trim_scale(w)::text and not (not p_whole and raw ~ '^\d+[.]\d{1,2}$') then left(raw, 20) || ' ' || chr(8594) || ' ' || trim_scale(w)::text end));
end $$;
revoke all on function public.text_tidy(text), public.mark_tidy(text, numeric, boolean) from public, anon, authenticated;

select pg_temp.patch('public.results_import(jsonb,boolean)', 'i int; portal int;', 'i int; portal int; tidy jsonb; fixes text[];');
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$select upper(trim(coalesce(x->>'student_id', ''))) || '|' || upper(trim(coalesce(x->>'course_code', ''))) pair$a$, $b$select upper(replace(public.text_tidy(x->>'student_id'), ' ', '')) || '|' || upper(public.text_tidy(x->>'course_code')) pair$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$marks := '{}'; old := null;$a$, $b$marks := '{}'; fixes := '{}'; old := null;$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$sid := upper(trim(coalesce(r->>'student_id', ''))); course := upper(trim(coalesce(r->>'course_code', '')));$a$, $b$sid := upper(replace(public.text_tidy(r->>'student_id'), ' ', '')); course := upper(public.text_tidy(r->>'course_code'));$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$      i := i + 1; v := trim(coalesce(r->>k, ''));
      if v = '' then marks := array_append(marks, null::int);
      elsif v ~ '^[0-9]{1,3}([.]0+)?$' and v::numeric <= tops[i] then marks := array_append(marks, v::numeric::int);
      elsif msg is null then msg := (array['Attendance','CA','Exams'])[i] || ' must be a whole number from 0 to ' || tops[i] || '.'; end if;$a$,
$b$      i := i + 1; tidy := public.mark_tidy(r->>k, tops[i], true);
      if tidy ? 'error' then msg := coalesce(msg, (array['Attendance','CA','Exams'])[i] || ' must be a whole number from 0 to ' || tops[i] || ': ' || (tidy->>'error') || '.');
      else marks := array_append(marks, (tidy->>'mark')::int); end if;
      if tidy ? 'note' then fixes := array_append(fixes, (array['Attendance','CA','Exams'])[i] || ' ' || (tidy->>'note')); end if;$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$coalesce('; confirmed after this warning: ' || warn, ''));$a$, $b$coalesce('; tidied: ' || nullif(array_to_string(fixes, ', '), ''), '') || coalesce('; confirmed after this warning: ' || warn, ''));$b$);
select pg_temp.patch('public.results_import(jsonb,boolean)', $a$'check', case when msg is null then warn end,$a$, $b$'check', case when msg is null then warn end, 'tidied', case when msg is null and cardinality(fixes) > 0 then to_jsonb(fixes) end,$b$);

-- Paper and practical exams keep decimals (two places), and Absent stays a real answer there.
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$aid uuid; sat timestamptz;$a$, $b$aid uuid; sat timestamptz; tidy jsonb; fix text;$b$);
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$mark := null; scores := '{}';$a$, $b$mark := null; fix := null; scores := '{}';$b$);
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$sid := trim(coalesce(r->>'student_id', '')); v := lower(trim(coalesce(r->>'mark', '')));$a$, $b$sid := replace(public.text_tidy(r->>'student_id'), ' ', ''); v := lower(public.text_tidy(r->>'mark'));$b$);
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$      if v = '' then msg := 'The mark is empty. Type 0 only if it really is zero, or Absent.';
      elsif v !~ '^[0-9]{1,4}([.][0-9]{1,2})?$' or v::numeric > top then msg := 'The mark must be a number from 0 to ' || trim_scale(top) || ', or Absent.';
      else mark := v::numeric; end if;$a$,
$b$      tidy := public.mark_tidy(v, top, false);
      if tidy ? 'empty' then msg := 'The mark is empty. Type 0 only if it really is zero, or Absent.';
      elsif tidy ? 'error' then msg := 'The mark must be a number from 0 to ' || trim_scale(top) || ', or Absent: ' || (tidy->>'error') || '.';
      else mark := (tidy->>'mark')::numeric; fix := tidy->>'note'; end if;$b$);
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$coalesce(before::text, 'none')));$a$, $b$coalesce(before::text, 'none')) || coalesce('; tidied: ' || fix, ''));$b$);
select pg_temp.patch('public.portal_exam_offline_marks(uuid,jsonb,text,date,boolean)', $a$'warning', warn, 'before', before,$a$, $b$'warning', warn, 'tidied', case when msg is null then fix end, 'before', before,$b$);

-- ---------- 5. exam candidates are admitted students of the course ----------
-- null when the person may sit the exam, otherwise a short reason.
create or replace function public.portal_exam_problem(p_exam uuid, p_email text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  with e as (select course_code from public.portal_exams where id = p_exam),
  apps as (select a.admission_decision = 'approved' ok, a.admin_archived_at is not null arch, k.deferred is not null on_course, coalesce(k.deferred, false) def
    from public.applications a join public.profiles p on p.id = a.user_id cross join e
    left join lateral (select coalesce(ac.deferred, false) deferred from public.application_courses ac where ac.application_id = a.id and ac.course_code = e.course_code limit 1) k on true
    where lower(p.email) = lower(trim(p_email)) and a.status not in ('rejected', 'expired'))
  select case
    when exists (select 1 from apps, e where ok and not arch and (e.course_code is null or (on_course and not def))) then null
    when not exists (select 1 from apps) then 'not_student'
    when not exists (select 1 from apps where ok) then 'not_admitted'
    when not exists (select 1 from apps where ok and not arch) then 'archived'
    when exists (select 1 from apps where ok and not arch and on_course) then 'deferred'
    else 'not_on_course' end $$;
create or replace function public.portal_exam_problem_text(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select case p when 'not_student' then 'not registered as a student' when 'not_admitted' then 'not admitted yet' when 'archived' then 'student record is archived' when 'deferred' then 'has deferred this course' when 'not_on_course' then 'not on this course' end $$;
-- The same question for someone already on the list. Work in progress is never interrupted.
create or replace function public.portal_exam_block(p_candidate uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select public.portal_exam_problem(c.exam_id, c.email) from public.portal_exam_candidates c
  where c.id = p_candidate and not exists (select 1 from public.portal_exam_attempts a where a.candidate_id = c.id and a.status = 'in_progress') $$;
create or replace function public.portal_exam_check_candidates(p_exam uuid)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
declare n int; who text;
begin
  select count(*), string_agg(full_name || ' (' || public.portal_exam_problem_text(p) || ')', ', ' order by full_name) filter (where k <= 8) into n, who
    from (select c.full_name, x.p, row_number() over (order by c.full_name) k from public.portal_exam_candidates c cross join lateral (select public.portal_exam_problem(p_exam, c.email) p) x
      where c.exam_id = p_exam and x.p is not null and not exists (select 1 from public.portal_exam_attempts a where a.candidate_id = c.id)) z;
  if n > 0 then raise exception using errcode = '22023', message = 'These candidates cannot sit this exam: ' || who || case when n > 8 then ' and ' || (n - 8) || ' more' else '' end || '. Correct their student records or remove them from the exam first.'; end if;
end $$;
revoke all on function public.portal_exam_problem(uuid, text), public.portal_exam_problem_text(text), public.portal_exam_block(uuid), public.portal_exam_check_candidates(uuid) from public, anon, authenticated;
grant execute on function public.portal_exam_problem(uuid, text), public.portal_exam_block(uuid) to service_role;

-- Adding: checked in the database, so no page or upload can go round it.
select pg_temp.patch('public.portal_exam_candidate_link()', $a$    perform public.portal_exam_identity(new.exam_id, new.email, new.candidate_ref);$a$,
$b$    perform public.portal_exam_identity(new.exam_id, new.email, new.candidate_ref);
    if auth.uid() is not null and (tg_op = 'INSERT' or lower(trim(new.email)) is distinct from old.email) and public.portal_exam_problem(new.exam_id, new.email) is not null then
      raise exception using errcode = '22023', message = 'Only admitted students of this course can be added: ' || public.portal_exam_problem_text(public.portal_exam_problem(new.exam_id, new.email)) || '.';
    end if;$b$);
create or replace function public.portal_exam_candidate_precheck(p_exam uuid, p_email text, p_ref text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb; p text;
begin
  if not public.portal_exam_can_manage(p_exam) then raise exception 'You cannot add candidates to this exam.'; end if;
  r := public.portal_exam_identity(p_exam, p_email, p_ref); p := public.portal_exam_problem(p_exam, p_email);
  if p is null then return r; end if;
  return jsonb_build_object('action', 'refuse', 'problem', p, 'message', initcap(left(public.portal_exam_problem_text(p), 1)) || substr(public.portal_exam_problem_text(p), 2) || '.');
end $$;
-- The exam list no longer creates student records.
drop function if exists public.portal_exam_register_student(uuid, uuid, uuid, text, text, text);

-- Publishing, reopening, signing in and starting.
select pg_temp.patch('public.portal_exam_set_status(uuid,text)', $a$    if e.closes_at is not null and e.closes_at <= now() then raise exception 'The closing time$a$, $b$    perform public.portal_exam_check_candidates(p_exam);
    if e.closes_at is not null and e.closes_at <= now() then raise exception 'The closing time$b$);
select pg_temp.patch('public.portal_exam_open(uuid,timestamptz,timestamptz)', $a$  update public.portal_exams set opens_at = v_opens$a$, $b$  perform public.portal_exam_check_candidates(p_exam);
  update public.portal_exams set opens_at = v_opens$b$);
select pg_temp.patch('public.portal_exam_start(text,text,uuid,text,text,text,text,text)', $a$  select count(*), coalesce(max(attempt_no), 0) into used, last_no$a$, $b$  if public.portal_exam_block(c.id) is not null then raise exception 'EXAM_NOT_ELIGIBLE'; end if;
  select count(*), coalesce(max(attempt_no), 0) into used, last_no$b$);
select pg_temp.patch('public.portal_exam_hall_ready(text,text,uuid,text,text)', $a$if c is null then raise exception 'EXAM_NOT_ALLOWED'; end if;$a$, $b$if c is null then raise exception 'EXAM_NOT_ALLOWED'; end if;
  if public.portal_exam_block(c) is not null then raise exception 'EXAM_NOT_ELIGIBLE'; end if;$b$);
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', $a$public.portal_exam_question_count(e.id) question_count,$a$, $b$public.portal_exam_question_count(e.id) question_count, case when e.status = 'published' then public.portal_exam_problem_text(public.portal_exam_block(c.id)) end not_eligible,$b$);
select pg_temp.patch('public.portal_exam_candidate_search(uuid,text,text,integer)', $a$jsonb_agg(to_jsonb(r)) from (select * from picked$a$, $b$jsonb_agg(to_jsonb(r) || jsonb_build_object('problem', public.portal_exam_problem_text(public.portal_exam_problem(p_exam, r.email)))) from (select * from picked$b$);

-- What a candidate types: the student ID while it is still their password, otherwise the password they chose.
-- Returns {ref}, {needs:'password'} when only the ID was given but they have their own password, or null.
create or replace function public.portal_exam_credential(p_email text, p_secret text)
returns jsonb language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare em text := lower(trim(coalesce(p_email, ''))); ref text; pw text; signed boolean; is_id boolean; own boolean;
begin
  select c.candidate_ref into ref from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id and e.status in ('published', 'closed')
    where c.email = em order by (lower(c.candidate_ref) = lower(trim(p_secret))) desc, c.created_at desc limit 1;
  if ref is null or coalesce(p_secret, '') = '' then return null; end if;
  is_id := lower(trim(p_secret)) = lower(ref);
  select u.encrypted_password, u.last_sign_in_at is not null into pw, signed from auth.users u where lower(u.email) = em limit 1;
  if pw is null or pw not like '$2%' then return case when is_id then jsonb_build_object('ref', ref) end; end if;
  if crypt(p_secret, pw) = pw then return jsonb_build_object('ref', ref); end if;
  if not is_id then return null; end if;
  own := signed and crypt(ref, pw) <> pw and not exists (select 1 from public.student_first_passwords f join auth.users u on u.id = f.user_id where lower(u.email) = em and crypt(f.student_id, pw) = pw);
  return case when own then '{"needs":"password"}'::jsonb else jsonb_build_object('ref', ref) end;
end $$;
revoke all on function public.portal_exam_credential(text, text) from public, anon, authenticated;
grant execute on function public.portal_exam_credential(text, text) to service_role;

-- ---------- 6. assignments: late work and submitted files ----------
alter table public.assignments add column if not exists allow_late boolean not null default false;
alter table public.submissions add column if not exists is_late boolean not null default false;
select pg_temp.patch('public.submit_assignment(uuid,uuid,text,text)', $a$if s.closed then raise exception 'This assignment is closed'; end if;$a$, $b$if s.closed then raise exception 'This assignment is closed'; end if;
  if s.due_at is not null and s.due_at < now() and not s.allow_late then raise exception 'The due date has passed. Ask your tutor if late work can be accepted.'; end if;$b$);
select pg_temp.patch('public.submit_assignment(uuid,uuid,text,text)', $a$insert into public.submissions(assignment_id,application_id,user_id,body,file_path)$a$, $b$insert into public.submissions(assignment_id,application_id,user_id,is_late,body,file_path)$b$);
select pg_temp.patch('public.submit_assignment(uuid,uuid,text,text)', $a$values(p_assignment,p_application,auth.uid(),p_body,p_file)$a$, $b$values(p_assignment,p_application,auth.uid(),coalesce(s.due_at < now(), false),p_body,p_file)$b$);
select pg_temp.patch('public.submit_assignment(uuid,uuid,text,text)', $a$set body=excluded.body,$a$, $b$set body=excluded.body, is_late=excluded.is_late,$b$);
select pg_temp.patch('public.tutor_submissions(uuid)', $a$s.submitted_at, s.marks$a$, $b$s.submitted_at, s.is_late, s.marks$b$);
select pg_temp.patch('public.portal_data()', $a$      s.file_required,
      s.external_url,
      s.question_set,
      ap.id as application_id,
      (
        select to_jsonb(q)
        from (
          select id, body, file_path, submitted_at,$a$, $b$      s.file_required,
      s.external_url,
      s.question_set,
      s.allow_late,
      ap.id as application_id,
      (
        select to_jsonb(q)
        from (
          select id, body, file_path, submitted_at, is_late,$b$);

create or replace function public.can_write_submission_file(p_name text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and split_part(p_name, '/', 1) = auth.uid()::text and split_part(p_name, '/', 3) <> ''
    and not exists (select 1 from public.submissions f where f.file_path = p_name)
    and exists (select 1 from public.assignments s join public.application_courses ac on ac.course_code = s.course_code and not coalesce(ac.deferred, false)
      join public.applications a on a.id = ac.application_id and a.user_id = auth.uid() and a.admission_decision = 'approved' and (s.intake_id is null or s.intake_id = a.intake_id)
      where s.id::text = split_part(p_name, '/', 2) and not s.closed and (s.due_at is null or s.due_at > now() or s.allow_late)
        and not exists (select 1 from public.submissions g where g.assignment_id = s.id and g.application_id = a.id and g.graded_at is not null)) $$;
revoke all on function public.can_write_submission_file(text) from public, anon;
grant execute on function public.can_write_submission_file(text) to authenticated;
drop policy if exists sub_write on storage.objects;
drop policy if exists sub_update on storage.objects;
create policy sub_write on storage.objects for insert to authenticated with check (bucket_id = 'submissions' and public.can_write_submission_file(name));

-- ---------- 7. passport photos: fixed once the form is in, unless staff allow a new one ----------
alter table public.applications add column if not exists photo_change_until timestamptz;
select pg_temp.patch('public.portal_data()', $a$      ap.passport_path,$a$, $b$      ap.passport_path,
      ap.photo_change_until,$b$);
create or replace function public.can_write_passport(p_name text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and split_part(p_name, '/', 1) = auth.uid()::text and exists (select 1 from public.applications a where a.user_id = auth.uid() and a.id::text = split_part(p_name, '/', 2)
    and (a.status in ('draft', 'pending_payment', 'paid') or (a.status not in ('expired', 'rejected') and (a.passport_path is null or coalesce(a.photo_change_until > now(), false))))) $$;
revoke all on function public.can_write_passport(text) from public, anon;
grant execute on function public.can_write_passport(text) to authenticated;
drop policy if exists pp_write on storage.objects;
drop policy if exists pp_update on storage.objects;
create policy pp_write on storage.objects for insert to authenticated with check (bucket_id = 'passports' and public.can_write_passport(name));
create policy pp_update on storage.objects for update to authenticated using (bucket_id = 'passports' and public.can_write_passport(name)) with check (bucket_id = 'passports' and public.can_write_passport(name));

create or replace function public.admin_allow_photo(p_application uuid, p_allow boolean default true)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; till timestamptz := case when p_allow then now() + interval '14 days' end;
begin
  if not public.can_write('applications') then raise exception using errcode = '42501', message = 'Your role cannot change student records.'; end if;
  update public.applications set photo_change_until = till where id = p_application and status in ('submitted', 'under_review', 'approved') returning * into a;
  if not found then raise exception using errcode = '22023', message = 'This applicant can still change the photo on the form.'; end if;
  if p_allow then insert into public.student_notifications(user_id, title, message, kind, action_url) values (a.user_id, 'Please add a new passport photo', 'The office asked for a new photo. Open My Profile in the next 14 days to add it.', 'info', 'portal#profile'); end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), case when p_allow then 'photo_change_allowed' else 'photo_change_stopped' end, coalesce(a.student_id, a.id::text), case when p_allow then 'New photo allowed for 14 days' end);
  return till;
end $$;
revoke all on function public.admin_allow_photo(uuid, boolean) from public, anon;
grant execute on function public.admin_allow_photo(uuid, boolean) to authenticated;

create or replace function public.student_photo_saved(p_application uuid, p_path text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype;
begin
  select * into a from public.applications where id = p_application and user_id = auth.uid() for update;
  if not found or a.status in ('expired', 'rejected') or not (a.passport_path is null or coalesce(a.photo_change_until > now(), false)) then raise exception using errcode = '42501', message = 'Your photo can no longer be changed. Ask the training office.'; end if;
  if p_path not like auth.uid() || '/' || a.id || '/%' or not exists (select 1 from storage.objects where bucket_id = 'passports' and name = p_path) then raise exception using errcode = '22023', message = 'The photo was not received. Please try again.'; end if;
  update public.applications set passport_path = p_path, photo_change_until = null where id = a.id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'photo_changed', coalesce(a.student_id, a.id::text), case when a.passport_path is null then 'First photo added' else 'Photo replaced; earlier file ' || a.passport_path end);
end $$;
revoke all on function public.student_photo_saved(uuid, text) from public, anon;
grant execute on function public.student_photo_saved(uuid, text) to authenticated;

-- ---------- 8. office notes stay with the office ----------
create table if not exists public.application_archive_notes(application_id uuid primary key references public.applications(id) on delete cascade, reason text, archived_by uuid, created_at timestamptz not null default now());
alter table public.application_archive_notes enable row level security;
revoke all on public.application_archive_notes from public, anon, authenticated;
grant select on public.application_archive_notes to authenticated;
drop policy if exists staff_read on public.application_archive_notes;
create policy staff_read on public.application_archive_notes for select to authenticated using (public.can_read('applications'));
insert into public.application_archive_notes(application_id, reason, archived_by, created_at) select id, admin_archive_reason, admin_archived_by, admin_archived_at from public.applications where admin_archived_at is not null on conflict do nothing;
update public.applications set admin_archive_reason = null, admin_archived_by = null where admin_archive_reason is not null or admin_archived_by is not null;
select pg_temp.patch('public.admin_archive_application(uuid,text)', $a$set admin_archived_at=now(),admin_archived_by=auth.uid(),admin_archive_reason=left(trim(p_reason),800) where id=p_application;$a$, $b$set admin_archived_at=now() where id=p_application;
 insert into public.application_archive_notes(application_id,reason,archived_by) values(p_application,left(trim(p_reason),800),auth.uid())
 on conflict(application_id) do update set reason=excluded.reason,archived_by=excluded.archived_by,created_at=now();$b$);
select pg_temp.patch('public.admin_restore_application(uuid)', $a$ select full_name into who$a$, $b$ delete from public.application_archive_notes where application_id=p_application;
 select full_name into who$b$);

-- Only the settings the public website needs can be read without being an administrator.
drop policy if exists ss_read on public.site_settings;

-- "Add a student" can be hidden from a role like any other page.
do $$ declare c text;
begin
  perform pg_temp.patch('public.admin_set_role_hidden_tabs(text,text[])', $a$'admin.bulkImport',$a$, $b$'admin.addStudent','admin.bulkImport',$b$);
  select pg_get_constraintdef(oid) into c from pg_constraint where conrelid = 'public.role_dashboard_hidden_tabs'::regclass and conname = 'role_dashboard_hidden_tabs_tab_check';
  if c not like '%''admin.bulkImport''::text%' then raise exception 'unexpected tab list'; end if;
  alter table public.role_dashboard_hidden_tabs drop constraint role_dashboard_hidden_tabs_tab_check;
  execute 'alter table public.role_dashboard_hidden_tabs add constraint role_dashboard_hidden_tabs_tab_check ' || replace(c, '''admin.bulkImport''::text', '''admin.addStudent''::text, ''admin.bulkImport''::text');
end $$;

-- ---------- 9. the student list is handed out and recorded in one step ----------
-- The list comes only from here, and the activity log entry (which nobody can edit or delete) is made in the same transaction.
create or replace function public.admin_student_list(p_scope text, p_intake uuid, p_course text, p_contacts boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare why text := left(regexp_replace(trim(coalesce(p_reason, '')), '\s+', ' ', 'g'), 300); money boolean := public.can_read('payments'); reg boolean := p_scope = 'registered'; out_rows jsonb; n int; ref bigint; at timestamptz; il text; cl text; rl text := public.staff_role();
begin
  if coalesce(rl, '') not in ('administrator', 'registrar', 'academic') or not public.can_read('applications') then
    raise exception using errcode = '42501', message = 'Only an administrator, registrar or academic coordinator can download the student list.'; end if;
  if p_scope is null or p_scope not in ('registered', 'all') then raise exception using errcode = '22023', message = 'Choose which list to download.'; end if;
  if length(why) < 5 then raise exception using errcode = '22023', message = 'Say why you need the list (at least 5 characters).'; end if;
  if p_intake is not null then select label into il from public.intakes where id = p_intake; if not found then raise exception using errcode = '22023', message = 'Choose a start date from the list.'; end if; end if;
  if nullif(p_course, '') is not null then select name into cl from public.courses where code = p_course; if not found then raise exception using errcode = '22023', message = 'Choose a course from the list.'; end if; end if;
  select coalesce(jsonb_agg(x.j order by x.intake, x.surname, x.first), '[]'::jsonb), count(*) into out_rows, n from (
    select lower(coalesce(a.form_data->>'surname', p.full_name, '')) surname, lower(coalesce(a.form_data->>'firstName', '')) first, i.opens_at intake,
      jsonb_build_object('id', a.id, 'student_id', a.student_id, 'name', coalesce(nullif(trim(concat_ws(' ', a.form_data->>'surname', a.form_data->>'firstName', a.form_data->>'otherNames')), ''), p.full_name), 'gender', a.form_data->>'gender',
        'intake', i.label, 'courses', (select string_agg(coalesce(c.name, ac.course_code), ', ' order by ac.course_code) from public.application_courses ac left join public.courses c on c.code = ac.course_code where ac.application_id = a.id),
        'started', a.created_at, 'decided', case when a.admission_decision = 'approved' then a.reviewed_at end, 'status', a.status, 'decision', a.admission_decision)
      || case when p_contacts then jsonb_build_object('email', p.email, 'phone', coalesce(nullif(a.form_data->>'phone', ''), p.phone)) else '{}'::jsonb end
      || case when money then jsonb_build_object('fee', a.total_ngn, 'owed', (select b.owed from public.fee_balance(a.id) b)) else '{}'::jsonb end
      || case when reg then '{}'::jsonb else jsonb_build_object('form', jsonb_build_object('occupation', a.form_data->>'occupation', 'education', a.form_data->>'education', 'laptop', a.form_data->>'laptop', 'battery', a.form_data->>'battery', 'skills', a.form_data->>'skills'), 'answers', a.extra_answers) end j
    from public.applications a join public.profiles p on p.id = a.user_id left join public.intakes i on i.id = a.intake_id
    where a.admin_archived_at is null and (not reg or (a.admission_decision = 'approved' and a.status not in ('expired', 'rejected'))) and (p_intake is null or a.intake_id = p_intake)
      and (cl is null or exists (select 1 from public.application_courses ac where ac.application_id = a.id and ac.course_code = p_course))) x;
  if n = 0 then raise exception using errcode = 'P0002', message = 'Nobody matches these choices, so nothing was downloaded.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'student_list_downloaded', n || case when reg then ' registered student' else ' application' end || case when n = 1 then '' else 's' end,
    'Role: ' || case rl when 'academic' then 'Academic coordinator' else initcap(rl) end || ' · Start date: ' || coalesce(il, 'all') || ' · Course: ' || coalesce(cl, 'all') || ' · Email and phone: ' || case when p_contacts then 'included' else 'left out' end || ' · Reason: ' || why)
    returning id, created_at into ref, at;
  return jsonb_build_object('record', ref, 'at', at, 'by', public.staff_name_or(), 'reason', why, 'intake', coalesce(il, 'All'), 'course', coalesce(cl, 'All'), 'rows', out_rows);
end $$;
revoke all on function public.admin_student_list(text, uuid, text, boolean, text) from public, anon;
grant execute on function public.admin_student_list(text, uuid, text, boolean, text) to authenticated;

-- The people who may download can see who downloaded before them.
create or replace function public.student_list_downloads(p_limit int default 10)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce(public.staff_role(), '') not in ('administrator', 'registrar', 'academic') or not public.can_read('applications') then raise exception using errcode = '42501', message = 'Your role cannot see this list.'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc, x.id desc) from (select id, actor_name, target, note, created_at from public.audit_log where action = 'student_list_downloaded' order by created_at desc, id desc limit greatest(1, least(coalesce(p_limit, 10), 50))) x), '[]'::jsonb);
end $$;
revoke all on function public.student_list_downloads(int) from public, anon;
grant execute on function public.student_list_downloads(int) to authenticated;
