-- Descriptive role guidance is separate from permissions and grants no access.
alter table public.staff_roles add column if not exists duties text not null default '';
alter table public.staff_roles add column if not exists dashboard_highlight text not null default '';
alter table public.staff_roles drop constraint if exists staff_roles_duties_length;
alter table public.staff_roles add constraint staff_roles_duties_length check (length(duties)<=4000);
alter table public.staff_roles drop constraint if exists staff_roles_dashboard_highlight_length;
alter table public.staff_roles add constraint staff_roles_dashboard_highlight_length check (length(dashboard_highlight)<=200);

-- Populate only empty fields, preserving organisation-specific role profiles.
update public.staff_roles r set
 duties=case when r.duties='' then v.duties else r.duties end,
 dashboard_highlight=case when r.dashboard_highlight='' then v.highlight else r.dashboard_highlight end
from (values
 ('administrator','Provide overall stewardship of the portal and its users. Approve authorised staff access, maintain roles and delegated permissions, review sensitive changes, and oversee system governance and operational accountability. Coordinate with responsible staff on service continuity and information security.','Guide the organisation’s portal, access and governance with care and accountability.'),
 ('registrar','Coordinate student admissions and records within assigned authority. Review applications and supporting information, maintain intake and enrolment records, communicate outcomes, and keep accurate, confidential documentation. Escalate exceptions and decisions outside the role’s authority.','Support applicants and maintain accurate, confidential student records.'),
 ('finance','Support accurate and timely financial administration within assigned authority. Review and reconcile payment evidence, follow up discrepancies, maintain clear records and communicate payment queries. Escalate exceptions and protect confidential financial information.','Keep payment records accurate and help resolve financial queries.'),
 ('academic','Coordinate academic delivery within assigned authority. Maintain course and intake information, support tutors, review learning and assessment activities, and help maintain accurate academic records. Escalate academic or operational issues when appropriate.','Support quality learning, academic coordination and accurate records.'),
 ('operations','Coordinate authorised day-to-day operational and website tasks. Maintain approved information and imagery where access has been granted, check content for accuracy and accessibility, and work with responsible colleagues to resolve issues. Escalate changes outside the role’s authority.','Keep authorised operations and website information accurate and useful.'),
 ('tutor','Deliver assigned teaching and support learners within the Tutor Portal. Prepare learning materials, manage assigned classes and assessments, provide constructive feedback, and maintain accurate academic records. Protect student information and escalate concerns.','Guide learners and provide clear, constructive academic support.'),
 ('viewer','Review information made available to the role for oversight and coordination. Handle information confidentially, report discrepancies to the responsible team, and avoid making changes outside explicitly granted permissions.','Use the information available to support informed oversight.'),
 ('hr','Coordinate authorised people and careers activities. Manage approved vacancies and applications, support fair human review and applicant communications, organise staff activities and learning, and maintain confidential records. Escalate decisions and access changes beyond the role’s authority.','Support colleagues and guide a fair, well-organised careers process.')
) as v(code,duties,highlight) where r.code=v.code;
-- Custom roles receive neutral editable guidance until the organisation adds
-- specific responsibilities; the text never implies permissions are granted.
update public.staff_roles set
 duties=case when duties='' then format('Carry out the responsibilities assigned to the %s role within authorised access. Keep records accurate, protect confidential information, coordinate with colleagues, and escalate matters beyond the role’s authority.',name) else duties end,
 dashboard_highlight=case when dashboard_highlight='' then 'Support the team through your assigned responsibilities.' else dashboard_highlight end
where duties='' or dashboard_highlight='';

-- Internal routine is not callable by clients; authorised wrappers use it in
-- the same transaction after their role-management checks have succeeded.
create or replace function public.role_profile_update_internal(p_code text,p_duties text,p_highlight text)
returns public.staff_roles language plpgsql security definer set search_path=public,pg_temp as $$
declare target public.staff_roles%rowtype; who text;
begin
 if length(coalesce(p_duties,''))>4000 or length(coalesce(p_highlight,''))>200 then raise exception 'Role profile is too long'; end if;
 update public.staff_roles set duties=trim(coalesce(p_duties,'')),dashboard_highlight=trim(coalesce(p_highlight,'')),updated_at=now() where code=p_code returning * into target;
 if not found then raise exception 'Role not found'; end if;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note) values(auth.uid(),who,'staff_role_profile_updated',p_code,'Role duties and dashboard highlight updated');
 return target;
end $$;
revoke all on function public.role_profile_update_internal(text,text,text) from public,anon,authenticated;

-- Profile-only editing follows the same delegated role boundaries as role editing.
create or replace function public.admin_set_role_profile(p_code text,p_duties text,p_highlight text)
returns public.staff_roles language plpgsql security definer set search_path=public,pg_temp as $$
declare target public.staff_roles%rowtype; super_admin boolean:=public.is_admin();
begin
 if auth.uid() is null or (not super_admin and not public.can_write('governance_roles')) then raise exception 'Role management access required'; end if;
 if not public.action_allowed('governance.role.edit') then raise exception 'You do not have permission to edit roles'; end if;
 select * into target from public.staff_roles where code=p_code for update;
 if not found then raise exception 'Role not found'; end if;
 if not super_admin and (target.is_system or p_code=public.staff_role() or not public.governance_role_within_scope(p_code)) then raise exception 'This role requires an administrator to change it'; end if;
 return public.role_profile_update_internal(p_code,p_duties,p_highlight);
end $$;
revoke all on function public.admin_set_role_profile(text,text,text) from public,anon;
grant execute on function public.admin_set_role_profile(text,text,text) to authenticated;

-- Keep role, task, navigation and profile changes in one transaction.
create or replace function public.admin_save_role_with_profile(
 p_code text,p_name text,p_description text,p_dashboard_modules text[],p_permissions jsonb,
 p_denied_actions text[],p_hidden_tabs text[],p_duties text,p_highlight text
) returns public.staff_roles language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.admin_save_role_with_dashboard_tabs(p_code,p_name,p_description,p_dashboard_modules,p_permissions,p_denied_actions,p_hidden_tabs);
 return public.role_profile_update_internal(p_code,p_duties,p_highlight);
end $$;
revoke all on function public.admin_save_role_with_profile(text,text,text,text[],jsonb,text[],text[],text,text) from public,anon;
grant execute on function public.admin_save_role_with_profile(text,text,text,text[],jsonb,text[],text[],text,text) to authenticated;

create or replace function public.delegated_save_role_with_profile(
 p_code text,p_name text,p_description text,p_dashboard_modules text[],p_permissions jsonb,p_duties text,p_highlight text
) returns public.staff_roles language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.admin_save_role(p_code,p_name,p_description,p_dashboard_modules,p_permissions);
 return public.role_profile_update_internal(p_code,p_duties,p_highlight);
end $$;
revoke all on function public.delegated_save_role_with_profile(text,text,text,text[],jsonb,text,text) from public,anon;
grant execute on function public.delegated_save_role_with_profile(text,text,text,text[],jsonb,text,text) to authenticated;
