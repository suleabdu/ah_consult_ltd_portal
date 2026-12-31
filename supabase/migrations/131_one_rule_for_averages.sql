-- V20.38: one rule for every average, total, grade and class position: the published results of the courses a student is taking.
-- A postponed course, or one kept for a later intake, counts when it is taken.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch('public.portal_data()', $a$        a.id as aid,
$a$, $b$        a.id as aid, a.created_at,
$b$);
select pg_temp.patch('public.portal_data()', $a$      join public.exam_results e on e.application_id = a.id
      where a.admission_decision = 'approved'
$a$, $b$      join public.exam_results e on e.application_id = a.id
      join public.application_courses ac on ac.application_id = a.id and ac.course_code = e.course_code and not ac.deferred
      where a.admission_decision = 'approved'
$b$);
select pg_temp.patch('public.portal_data()', 'group by a.id, a.intake_id, a.user_id', 'group by a.id, a.intake_id, a.user_id, a.created_at');
-- The position is among the students who can be compared: those with every result published. It was shown out of everyone admitted.
select pg_temp.patch('public.portal_data()', $a$        select count(*)
        from public.applications x
        where x.intake_id = ranked.intake_id
          and x.admission_decision = 'approved'
$a$, $b$        select count(*)
        from ranked peer
        where peer.intake_id = ranked.intake_id
$b$);
-- The newest admission, as on the results page.
select pg_temp.patch('public.portal_data()', 'order by aid desc', 'order by created_at desc');
select pg_temp.patch('public.my_full_result()', $a$e.published_at is not null and e.grading_model <> 'needs_review' as ok from$a$, $b$e.published_at is not null and e.grading_model <> 'needs_review' and k.taking <> 'later' as ok from$b$);
-- Each course keeps the grade letters of the rules it was marked under, as on the PDF documents and the public check.
select pg_temp.patch('public.my_full_result()', $a$'items', items, 'scheme_id', scheme_id,$a$, $b$'items', items, 'bands', (select s.bands from public.grading_schemes s where s.id = scheme_id), 'scheme_id', scheme_id,$b$);
