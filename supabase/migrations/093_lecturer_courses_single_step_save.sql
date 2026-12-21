-- V20.2.5: save a tutor's courses in one step.
-- The Admin dashboard used to delete every lecturer_courses row for a tutor and then insert the ticked
-- courses as two separate requests. If the second request failed (or the connection dropped), the tutor
-- was left with no courses, and a failed delete was not noticed. admin_set_lecturer_courses replaces the
-- set inside one transaction: it removes only unticked courses, adds new ones, and either all of it
-- happens or none of it does. Same permission as the table rule (lc_write: can_write('lecturers')).

create or replace function public.admin_set_lecturer_courses(p_lecturer uuid, p_courses text[])
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare want text[]; unknown text; who text; tutor text; removed integer; added integer;
begin
  if not public.can_write('lecturers') then
    raise exception 'You do not have permission to change tutor courses.' using errcode = '42501';
  end if;
  select full_name into tutor from public.lecturers where id = p_lecturer;
  if not found then raise exception 'Tutor not found.' using errcode = 'P0002'; end if;
  if coalesce(array_length(p_courses, 1), 0) > 200 then
    raise exception 'Too many courses in one request.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct c order by c), '{}') into want
    from (select nullif(trim(x), '') c from unnest(coalesce(p_courses, '{}')) x) t where c is not null;
  select c into unknown from unnest(want) c where not exists (select 1 from public.courses where code = c) limit 1;
  if unknown is not null then raise exception 'Unknown course: %', unknown using errcode = '22023'; end if;

  delete from public.lecturer_courses where lecturer_id = p_lecturer and course_code <> all(want);
  get diagnostics removed = row_count;
  insert into public.lecturer_courses(lecturer_id, course_code)
    select p_lecturer, c from unnest(want) c on conflict do nothing;
  get diagnostics added = row_count;

  if removed > 0 or added > 0 then
    select full_name into who from public.staff where id = auth.uid();
    insert into public.audit_log(actor, actor_name, action, target, note)
    values (auth.uid(), coalesce(who, 'Staff'), 'lecturer_courses_set', p_lecturer::text,
            left(coalesce(tutor, '') || ': ' || coalesce(nullif(array_to_string(want, ', '), ''), 'no courses')
                 || ' (+' || added || ' / -' || removed || ')', 500));
  end if;
  return coalesce(array_length(want, 1), 0);
end $$;
revoke all on function public.admin_set_lecturer_courses(uuid, text[]) from public, anon;
grant execute on function public.admin_set_lecturer_courses(uuid, text[]) to authenticated;
