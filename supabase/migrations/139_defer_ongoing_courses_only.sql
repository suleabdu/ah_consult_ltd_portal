-- V20.44: only an ongoing course can be deferred. A course with a published result is completed; a course being repeated has no result yet, so it is ongoing again.
create or replace function public.completed_courses_among(p_application uuid, p_courses text[]) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select string_agg(c.name || ' (' || c.category || ')', ', ' order by c.name, c.category)
  from public.exam_results r join public.courses c on c.code = r.course_code
  where r.application_id = p_application and r.course_code = any(p_courses) and r.published_at is not null and r.grading_model <> 'needs_review'
$$;
revoke all on function public.completed_courses_among(uuid, text[]) from public, anon, authenticated;
create or replace function pg_temp.patch139(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
-- The whole intake means every course still going on.
select pg_temp.patch139('public.request_deferment(uuid,text,text[],text,text,uuid)',
  'from application_courses where application_id = a.id and not deferred;',
  'from application_courses where application_id = a.id and not deferred and public.completed_courses_among(a.id, array[course_code]) is null;');
select pg_temp.patch139('public.request_deferment(uuid,text,text[],text,text,uuid)',
  'if exists (select 1 from deferments d where d.application_id = a.id',
  $b$if public.completed_courses_among(a.id, codes) is not null then raise exception 'You have completed % and have the result, so it cannot be deferred. Choose a course you are still taking.', public.completed_courses_among(a.id, codes); end if;
  if exists (select 1 from deferments d where d.application_id = a.id$b$);
-- A result may be published while a request waits.
select pg_temp.patch139('public.admin_review_deferment(uuid,text,text)',
  $a$if p_decision = 'approved' then$a$,
  $b$if p_decision = 'approved' then
    if public.completed_courses_among(r.application_id, r.course_codes) is not null then raise exception 'The student has completed % and has the result, so it cannot be deferred. Reject this request; the student can ask again for a course still going on.', public.completed_courses_among(r.application_id, r.course_codes); end if;$b$);
select pg_temp.patch139('public.student_deferment_options(uuid)',
  'where ac.application_id=a.id and not ac.deferred)',
  'where ac.application_id=a.id and not ac.deferred and public.completed_courses_among(a.id, array[ac.course_code]) is null)');
