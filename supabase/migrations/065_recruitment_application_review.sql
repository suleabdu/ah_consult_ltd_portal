-- Interview shortlisting and rejection are decisions on applications; they do
-- not delete a record or send a message to an applicant.
alter table public.recruitment_applications
 add column if not exists review_status text not null default 'new'
   check (review_status in ('new','shortlisted','rejected')),
 add column if not exists reviewed_at timestamptz,
 add column if not exists reviewed_by uuid references auth.users(id) on delete set null;

-- Extend the finite deny-only action catalogue; module permissions and all
-- existing protected-role rules remain the authorization baseline.
alter table public.role_action_restrictions drop constraint if exists role_action_restrictions_action_check;
alter table public.role_action_restrictions add constraint role_action_restrictions_action_check check(action in (
 'recruitment.vacancy.create','recruitment.vacancy.edit','recruitment.vacancy.delete','recruitment.vacancy.publish',
 'recruitment.question.create','recruitment.question.edit','recruitment.question.delete','recruitment.question.copy',
 'recruitment.application.request_deletion','recruitment.application.shortlist','recruitment.application.reject',
 'recruitment.feedback.email','recruitment.feedback.whatsapp',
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
 'recruitment.feedback.email','recruitment.feedback.whatsapp',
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
 insert into public.audit_log(actor,actor_name,action,target,note) values(auth.uid(),coalesce(actor_name,'Administrator'),'role_action_restrictions_changed',p_role,'Restricted action settings updated');
end $$;

create or replace function public.recruitment_review_applications(p_ids uuid[],p_decision text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.recruitment_applications%rowtype; actor_name text; affected integer:=0; new_status text; action_name text;
begin
 if auth.uid() is null or not public.can_write('recruitment') then raise exception 'Recruitment review access required'; end if;
 if p_decision='shortlist' then new_status:='shortlisted'; action_name:='recruitment.application.shortlist';
 elsif p_decision='reject' then new_status:='rejected'; action_name:='recruitment.application.reject';
 else raise exception 'Choose a valid review decision'; end if;
 if not public.action_allowed(action_name) then raise exception 'You do not have permission to make this decision'; end if;
 if p_ids is null or cardinality(p_ids) not between 1 and 100
    or exists(select 1 from unnest(p_ids) id where id is null)
    or (select count(distinct id) from unnest(p_ids) id)<>cardinality(p_ids) then
   raise exception 'Select between one and 100 distinct applications';
 end if;
 -- Lock in a deterministic order, then validate the whole selection before
 -- writing any decisions. A failed check rolls back the entire batch.
 perform 1 from public.recruitment_applications where id=any(p_ids) order by id for update;
 if (select count(*) from public.recruitment_applications where id=any(p_ids))<>cardinality(p_ids) then raise exception 'One or more applications are no longer available'; end if;
 if exists(select 1 from public.recruitment_deletion_requests where application_id=any(p_ids) and status='approved') then raise exception 'An application is being permanently deleted and cannot be reviewed'; end if;
 select full_name into actor_name from public.staff where id=auth.uid();
 for item in select * from public.recruitment_applications where id=any(p_ids) order by id loop
   if item.review_status is distinct from new_status then
     update public.recruitment_applications set review_status=new_status,reviewed_at=now(),reviewed_by=auth.uid() where id=item.id;
     insert into public.audit_log(actor,actor_name,action,target,note)
       values(auth.uid(),coalesce(actor_name,'Staff'),'recruitment_application_reviewed',item.id::text,'Decision: '||new_status||'; previous: '||coalesce(item.review_status,'new'));
     affected:=affected+1;
   end if;
 end loop;
 return jsonb_build_object('updated',affected,'selected',cardinality(p_ids),'status',new_status);
end $$;
revoke all on function public.recruitment_review_applications(uuid[],text) from public,anon;
grant execute on function public.recruitment_review_applications(uuid[],text) to authenticated;

-- Narrow the existing HR activities module without creating new privileges.
drop policy if exists hr_activities_insert on public.hr_activities;
create policy hr_activities_insert on public.hr_activities for insert to authenticated
 with check(public.can_write('hr_activities') and public.action_allowed('hr.activity.create') and created_by=auth.uid());
drop policy if exists hr_activities_update on public.hr_activities;
create policy hr_activities_update on public.hr_activities for update to authenticated
 using(public.can_write('hr_activities') and public.action_allowed('hr.activity.edit'))
 with check(public.can_write('hr_activities') and public.action_allowed('hr.activity.edit'));
drop policy if exists hr_activities_delete on public.hr_activities;
create policy hr_activities_delete on public.hr_activities for delete to authenticated
 using(public.can_write('hr_activities') and public.action_allowed('hr.activity.delete'));

create or replace function public.hr_email_team(p_subject text,p_message text) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare total integer; who text;
begin
  if not public.can_write('hr_activities') or not public.action_allowed('hr.activity.email_team') then raise exception 'HR communication access required'; end if;
  if length(trim(coalesce(p_subject,''))) not between 3 and 140 or length(trim(coalesce(p_message,''))) not between 5 and 4000 then
    raise exception 'Enter a subject and message within the permitted length';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hr_team_email:'||auth.uid()::text,0));
  if exists(select 1 from public.audit_log where actor=auth.uid() and action='hr_team_email_queued'
      and created_at>now()-interval '5 minutes') then raise exception 'Please wait five minutes between team emails'; end if;
  insert into public.communication_outbox(user_id,channel,recipient,subject,message,metadata)
  select s.id,'email',s.email,trim(p_subject),trim(p_message),jsonb_build_object('source','hr_team_notice','actor',auth.uid())
    from public.staff s where s.status='approved' and nullif(trim(s.email),'') is not null;
  get diagnostics total=row_count;
  select full_name into who from public.staff where id=auth.uid();
  insert into public.audit_log(actor,actor_name,action,target,note)
    values(auth.uid(),who,'hr_team_email_queued','staff',total::text||' recipients');
  return total;
end $$;
