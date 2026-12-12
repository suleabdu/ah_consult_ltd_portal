-- 085_exam_one_at_a_time.sql
-- A candidate sits one exam at a time. Candidates already see only the exams registered to
-- their own email address and ID (sign-in, results and starting all match both), and an
-- attempt can only start between the exam's opening and closing times. When two of a
-- person's exams are open at the same time, this guard stops a second exam from starting
-- while the first is still running; they can start it once the first is submitted or its
-- time has ended. Resuming the running exam is unaffected (it does not insert an attempt).

create or replace function public.portal_exam_one_at_a_time()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; busy text;
begin
  if new.status <> 'in_progress' then return new; end if;
  select c.email into who from public.portal_exam_candidates c where c.id = new.candidate_id;
  if who is null then return new; end if;
  select e.title into busy
  from public.portal_exam_attempts a
  join public.portal_exam_candidates c on c.id = a.candidate_id
  join public.portal_exams e on e.id = a.exam_id
  where c.email = who and a.exam_id <> new.exam_id and a.status = 'in_progress'
    and (a.deadline_at is null or a.deadline_at > now())
  limit 1;
  if busy is not null then
    raise exception 'EXAM_ANOTHER_IN_PROGRESS: finish "%" first', busy;
  end if;
  return new;
end $$;
revoke all on function public.portal_exam_one_at_a_time() from public, anon, authenticated;

drop trigger if exists portal_exam_attempts_one_at_a_time on public.portal_exam_attempts;
create trigger portal_exam_attempts_one_at_a_time before insert on public.portal_exam_attempts
  for each row execute function public.portal_exam_one_at_a_time();
