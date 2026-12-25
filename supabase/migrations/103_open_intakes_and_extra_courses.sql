-- V20.13: a current student may apply for any open intake, and may add courses while their programme runs.
-- Before this, a new intake needed a finished programme, and courses could only be added while the student's
-- own intake was still taking applications. Payment, Finance review and academic approval are unchanged.

-- Some functions were first installed from a Windows checkout and hold CRLF line endings, so those are ignored here.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. applying for another intake ----------
-- One application at a time: an unfinished one is completed (or decided) before another is started.
create or replace function public.ahct_next_intake_eligibility_for_user(p_user uuid, p_intake uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare busy record; cur uuid;
begin
  if p_user is null then return jsonb_build_object('eligible', false, 'reason', 'A signed-in student account is required.'); end if;
  if p_intake is not null and not exists (select 1 from public.intakes i where i.id = p_intake and i.is_active
      and (i.opens_at is null or i.opens_at <= now()) and (i.closes_at is null or i.closes_at >= now())) then
    return jsonb_build_object('eligible', false, 'reason', 'This intake is no longer open for applications.');
  end if;
  select ap.id, i.label into busy from public.applications ap join public.intakes i on i.id = ap.intake_id
   where ap.user_id = p_user and ap.status not in ('expired','rejected') and coalesce(ap.admission_decision, 'pending') not in ('approved','rejected')
   order by ap.created_at desc limit 1;
  if found then
    return jsonb_build_object('eligible', false, 'in_progress', busy.id,
      'reason', 'Your application for ' || busy.label || ' is still in progress. Finish it, or wait for the decision, before you start another one.');
  end if;
  select id into cur from public.applications where user_id = p_user and admission_decision = 'approved' order by created_at desc limit 1;
  return jsonb_build_object('eligible', true, 'current_application_id', cur, 'reason', 'You may apply for any open intake.');
end $$;
revoke all on function public.ahct_next_intake_eligibility_for_user(uuid,uuid) from public, anon, authenticated;
grant execute on function public.ahct_next_intake_eligibility_for_user(uuid,uuid) to service_role;

-- The portal shows when each open intake closes.
select pg_temp.patch('public.portal_data()', $a$jsonb_build_object('id', id, 'label', label) order by label$a$, $b$jsonb_build_object('id', id, 'label', label, 'closes_at', closes_at) order by closes_at nulls last, label$b$);

-- ---------- 2. adding a course to the current programme ----------
-- Null when a course may be added, otherwise the reason it may not. The programme runs for the intake's
-- programme length after applications close (or after admission, if that was later).
create or replace function public.course_addition_block(p_application uuid)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when a.admission_decision is distinct from 'approved' then 'You can add another course after your admission is approved.'
    when a.status in ('expired','rejected') then 'This application is closed, so courses can no longer be added to it.'
    when not i.is_active then 'This intake has been closed by the office. You can apply for an open intake instead.'
    when i.closes_at is not null and now() > greatest(i.closes_at, coalesce(a.reviewed_at, i.closes_at)) + make_interval(months => coalesce(i.programme_duration_months, 3)::int)
      then 'This programme has ended. You can apply for an open intake instead.'
  end from public.applications a join public.intakes i on i.id = a.intake_id where a.id = p_application
$$;
revoke all on function public.course_addition_block(uuid) from public, anon, authenticated;

create or replace function public.student_course_addition_eligibility(p_application uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a record; why text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select ap.id, i.label into a from public.applications ap join public.intakes i on i.id = ap.intake_id
   where ap.user_id = auth.uid() and ap.admission_decision = 'approved' and (p_application is null or ap.id = p_application)
   order by ap.created_at desc limit 1;
  if not found then return jsonb_build_object('eligible', false, 'reason', 'You can add another course after your admission is approved.'); end if;
  why := public.course_addition_block(a.id);
  return jsonb_build_object('eligible', why is null, 'application_id', a.id, 'intake_label', a.label, 'reason', coalesce(why, 'You can add another course to this programme.'));
end $$;
revoke all on function public.student_course_addition_eligibility(uuid) from public, anon;
grant execute on function public.student_course_addition_eligibility(uuid) to authenticated;

select pg_temp.patch('public.student_course_addition_options(uuid)', $a$     and i.is_active
     and (i.opens_at is null or i.opens_at<=now())
     and (i.closes_at is null or i.closes_at>=now())$a$, $b$     and public.course_addition_block(ap.id) is null$b$);
select pg_temp.patch('public.request_course_addition(uuid,text)', $a$  if not exists(
    select 1 from public.intakes i where i.id=a.intake_id and i.is_active
      and (i.opens_at is null or i.opens_at<=now())
      and (i.closes_at is null or i.closes_at>=now())
  ) then
    raise exception 'This intake is closed, so another course cannot be added';
  end if;$a$, $b$  if public.course_addition_block(a.id) is not null then raise exception '%', public.course_addition_block(a.id); end if;$b$);

-- Where to pay for an added course: the office's own bank-transfer method (Payment Methods). Students registered by
-- the office have no payment account on their application, so they were told to ask Finance.
create or replace function public.student_payment_account()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('bank', p.config->>'bank_name', 'account_name', p.config->>'account_name', 'account_number', p.config->>'account_number')
    from public.payment_providers p
   where p.enabled and p.kind = 'manual' and coalesce(p.config->>'account_number', '') <> ''
     and exists (select 1 from public.applications a where a.user_id = auth.uid() and a.admission_decision = 'approved')
   order by p.is_default desc, p.updated_at desc limit 1
$$;
revoke all on function public.student_payment_account() from public, anon;
grant execute on function public.student_payment_account() to authenticated;
