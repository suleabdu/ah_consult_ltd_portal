-- Shared by the exam tests (\ir as_student.sql): makes a person an admitted student of the exam's course, as migration 112 requires.
create function pg_temp.enrol(p_exam uuid, p_email text, p_ref text) returns void language plpgsql security definer as $$
declare u uuid; a uuid; code text; was text := current_setting('request.jwt.claim.sub', true); i uuid;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  select course_code, intake_id into code, i from public.portal_exams where id = p_exam;
  select id into u from auth.users where lower(email) = lower(p_email);
  if u is null then insert into auth.users(id, email) values (gen_random_uuid(), lower(p_email)) returning id into u; end if;
  insert into public.profiles(id, full_name, email) values (u, split_part(p_email, '@', 1), lower(p_email)) on conflict (id) do update set email = excluded.email;
  select id into a from public.applications where user_id = u and admission_decision = 'approved' limit 1;
  if a is null then insert into public.applications(user_id, intake_id, status, admission_decision, student_id) values (u, coalesce(i, (select id from public.intakes limit 1)), 'approved', 'approved', p_ref) returning id into a; end if;
  if code is not null then insert into public.application_courses(application_id, course_code, fee_ngn) values (a, code, 0) on conflict do nothing; end if;
  perform set_config('request.jwt.claim.sub', coalesce(was, ''), true);
end $$;
