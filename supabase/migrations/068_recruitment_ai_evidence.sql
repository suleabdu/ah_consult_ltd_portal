-- Add one deny-only action for AI-assisted evidence summaries. This never
-- grants recruitment access or performs an employment decision.
alter table public.role_action_restrictions drop constraint if exists role_action_restrictions_action_check;
alter table public.role_action_restrictions add constraint role_action_restrictions_action_check check(action in (
 'recruitment.vacancy.create','recruitment.vacancy.edit','recruitment.vacancy.delete','recruitment.vacancy.publish',
 'recruitment.question.create','recruitment.question.edit','recruitment.question.delete','recruitment.question.copy',
 'recruitment.application.request_deletion','recruitment.application.shortlist','recruitment.application.reject',
 'recruitment.feedback.email','recruitment.feedback.whatsapp','recruitment.ai_review',
 'hr.activity.create','hr.activity.edit','hr.activity.delete','hr.activity.email_team',
 'governance.team.approve','governance.team.reject','governance.team.suspend','governance.team.restore_pending','governance.team.assign_role',
 'governance.role.create','governance.role.edit','governance.role.delete'));

create or replace function public.admin_set_role_action_restrictions(p_role text,p_denied_actions text[])
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare act text; actor_name text;
 allowed constant text[] := array[
 'recruitment.vacancy.create','recruitment.vacancy.edit','recruitment.vacancy.delete','recruitment.vacancy.publish',
 'recruitment.question.create','recruitment.question.edit','recruitment.question.delete','recruitment.question.copy',
 'recruitment.application.request_deletion','recruitment.application.shortlist','recruitment.application.reject',
 'recruitment.feedback.email','recruitment.feedback.whatsapp','recruitment.ai_review',
 'hr.activity.create','hr.activity.edit','hr.activity.delete','hr.activity.email_team',
 'governance.team.approve','governance.team.reject','governance.team.suspend','governance.team.restore_pending','governance.team.assign_role',
 'governance.role.create','governance.role.edit','governance.role.delete'];
begin
 if not public.is_admin() then raise exception 'Super administrator access required'; end if;
 if p_role is null or p_role='administrator' then raise exception 'Administrator access cannot be restricted'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ahct_role_change:'||p_role,0));
 if not exists(select 1 from public.staff_roles where code=p_role) then raise exception 'Role not found'; end if;
 if exists(select 1 from unnest(coalesce(p_denied_actions,'{}'::text[])) x where x is null or not(x=any(allowed))) then raise exception 'Unknown action restriction'; end if;
 delete from public.role_action_restrictions where role=p_role;
 foreach act in array coalesce(p_denied_actions,'{}'::text[]) loop
  insert into public.role_action_restrictions(role,action) values(p_role,act) on conflict do nothing;
 end loop;
 select full_name into actor_name from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(actor_name,'Administrator'),'role_action_restrictions_changed',p_role,'Restricted action settings updated');
end $$;

-- Record an attempt, without storing applicant content or the model response.
create or replace function public.recruitment_record_ai_evidence_request(p_application uuid,p_vacancy uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare who text;
begin
 if auth.uid() is null or not public.can_write('recruitment') or not public.action_allowed('recruitment.ai_review') then
  raise exception 'You do not have permission to request an AI evidence summary';
 end if;
 if not exists(select 1 from public.recruitment_applications where id=p_application and vacancy_id=p_vacancy) then
  raise exception 'Application not found';
 end if;
 if exists(select 1 from public.recruitment_deletion_requests where application_id=p_application and status='approved') then
  raise exception 'The application is being deleted';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('recruitment-ai-audit:'||auth.uid()::text,0));
 if (select count(*) from public.audit_log where actor=auth.uid() and action='recruitment_ai_evidence_requested' and created_at>now()-interval '1 hour')>=60 then
  raise exception 'AI review limit reached; please try again later';
 end if;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(who,'Staff'),'recruitment_ai_evidence_requested',p_application::text,'External evidence summary requested; human review required');
end $$;
revoke all on function public.recruitment_record_ai_evidence_request(uuid,uuid) from public,anon;
grant execute on function public.recruitment_record_ai_evidence_request(uuid,uuid) to authenticated;
