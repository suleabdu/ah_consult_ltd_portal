-- V20.19, CBT stage 4: optional marks taken off for a wrong choice.
-- Off for every exam until someone turns it on. An unanswered question never loses marks, and no exam goes below 0.

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

alter table public.portal_exams add column wrong_mark numeric(4,3) not null default 0
  constraint portal_exams_wrong_mark_check check (wrong_mark in (0, 0.25, 0.333, 0.5, 1));
comment on column public.portal_exams.wrong_mark is 'Share of a question''s marks taken off for a wrong choice (single, several answers, true or false). 0 = nothing is taken off.';

do $$ declare f text := 'public.portal_exam_autoscore(uuid,jsonb,jsonb)'; begin
  perform pg_temp.patch(f, 'manual boolean := false;', 'manual boolean := false; cut numeric := (select wrong_mark from public.portal_exams where id = p_exam);');
  perform pg_temp.patch(f, '    if got is not null then scores', E'    if got = 0 and cut > 0 and q.kind in (''single'',''multiple'',''true_false'') and q.correct is not null and public.portal_exam_answered(ans) then got := -round(q.marks * cut, 2); end if;\n    if got is not null then scores');
  perform pg_temp.patch(f, '''auto_score'', total', '''auto_score'', greatest(total, 0)');
end $$;
select pg_temp.patch('public.portal_exam_recompute(uuid)', E'    end loop;\n  end if;', E'    end loop;\n    total := greatest(total, 0);\n  end if;');
select pg_temp.patch('public.portal_exam_paper(uuid)', '''late_minutes'', e.late_minutes)', '''late_minutes'', e.late_minutes, ''wrong_mark'', e.wrong_mark)');
select pg_temp.patch('public.portal_exam_candidate_exams(text,text)', 'e.layout, e.late_minutes,', 'e.layout, e.late_minutes, e.wrong_mark,');

-- The rule candidates agreed to cannot change once someone has started.
create function public.portal_exam_wrong_mark_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.wrong_mark is distinct from old.wrong_mark and exists (select 1 from public.portal_exam_attempts where exam_id = new.id) then
    raise exception 'Marks for wrong answers cannot change after candidates have started this exam.'; end if;
  return new;
end $$;
revoke all on function public.portal_exam_wrong_mark_guard() from public, anon, authenticated;
create trigger portal_exams_wrong_mark before update of wrong_mark on public.portal_exams for each row execute function public.portal_exam_wrong_mark_guard();
