-- Run only in a new disposable PostgreSQL database as a superuser.
-- psql -v ON_ERROR_STOP=1 -f tests/sql/recruitment_action_restrictions_regression.sql
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
grant usage on schema auth to authenticated;
create table public.staff_roles(code text primary key,name text,description text,dashboard_modules text[],is_system boolean default false,updated_at timestamptz default now());
create table public.staff(id uuid primary key,full_name text,role text,status text);
create table public.role_permissions(role text,module text,level text,primary key(role,module));
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create function public.staff_role() returns text language sql security definer stable as $$ select role from public.staff where id=auth.uid() and status='approved' $$;
create function public.is_admin() returns boolean language sql security definer stable as $$ select coalesce(public.staff_role()='administrator',false) $$;
create function public.perm(m text) returns text language sql security definer stable as $$ select case when public.is_admin() then 'write' else coalesce((select level from public.role_permissions where role=public.staff_role() and module=m),'none') end $$;
create function public.can_write(m text) returns boolean language sql security definer stable as $$ select public.perm(m)='write' $$;
create function public.can_read(m text) returns boolean language sql security definer stable as $$ select public.perm(m) in ('read','write') $$;
create table public.recruitment_vacancies(id uuid primary key,created_by uuid,status text,opens_at timestamptz,closes_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),published_at timestamptz,feature_homepage boolean default false,feature_studenthub boolean default false,feature_recruitment boolean default false);
create table public.recruitment_questions(id uuid primary key default gen_random_uuid(),vacancy_id uuid references public.recruitment_vacancies(id),prompt text,kind text,required boolean,options jsonb,sort_order integer,created_at timestamptz default now());
create table public.recruitment_deletion_requests(id uuid primary key default gen_random_uuid());
alter table public.recruitment_vacancies enable row level security;
alter table public.recruitment_questions enable row level security;
grant select,insert,update,delete on public.recruitment_vacancies,public.recruitment_questions to authenticated;
create policy vacancy_read on public.recruitment_vacancies for select to authenticated using (public.can_read('recruitment'));
create policy question_read on public.recruitment_questions for select to authenticated using (public.can_read('recruitment'));
insert into public.staff_roles(code,name,is_system) values ('administrator','Administrator',true),('hr','HR',true),('limited','Limited',false),('broader','Broader',false);
insert into public.staff values ('11111111-1111-4111-8111-111111111111','Admin','administrator','approved'),('22222222-2222-4222-8222-222222222222','HR','hr','approved'),('33333333-3333-4333-8333-333333333333','Colleague','limited','pending');
insert into public.role_permissions values ('hr','recruitment','write'),('hr','governance_roles','write'),('hr','governance_team','write'),('limited','recruitment','write'),('broader','recruitment','write');
insert into public.recruitment_vacancies(id,created_by,status,opens_at,closes_at) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','open',now()-interval '1 day',now()+interval '1 day');
insert into public.recruitment_vacancies(id,created_by,status,opens_at,closes_at) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','draft',now()-interval '1 day',now()+interval '1 day');
insert into public.recruitment_questions(id,vacancy_id,prompt,kind) values('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Existing question','text');
\ir ../../supabase/migrations/062_restricted_recruitment_governance_actions.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array['recruitment.vacancy.delete','recruitment.vacancy.publish','recruitment.question.create','recruitment.question.copy','recruitment.application.request_deletion','governance.team.assign_role','governance.role.edit','governance.role.delete']);
select public.admin_set_role_action_restrictions('limited',array['recruitment.vacancy.delete','recruitment.vacancy.publish','recruitment.question.create','recruitment.question.copy','recruitment.application.request_deletion','governance.team.assign_role','governance.role.edit','governance.role.delete']);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
set local role authenticated;
do $$
declare n integer; status_row public.staff%rowtype;
begin
 if public.action_allowed('recruitment.vacancy.delete') then raise exception 'Denied task still allowed'; end if;
 if not public.action_allowed('recruitment.vacancy.edit') then raise exception 'Unrestricted task was denied'; end if;
 update public.recruitment_vacancies set updated_at=now() where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; get diagnostics n=row_count;
 if n<>1 then raise exception 'Unrestricted vacancy edit failed'; end if;
 delete from public.recruitment_vacancies where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; get diagnostics n=row_count;
 if n<>0 then raise exception 'RLS allowed denied vacancy deletion'; end if;
 begin
  insert into public.recruitment_questions(vacancy_id,prompt,kind) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Question','text');
  raise exception 'RLS allowed denied question creation';
 exception when insufficient_privilege then null; end;
 begin
  update public.recruitment_questions set vacancy_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  raise exception 'Question move bypassed create/delete restriction';
 exception when raise_exception then if sqlerrm <> 'You need permission to create and delete questions to move one' then raise; end if; end;
 begin
  perform public.recruitment_publish_vacancy('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true,false,true);
  raise exception 'Denied publication was allowed';
 exception when raise_exception then if sqlerrm <> 'Recruitment publishing access required' then raise; end if; end;
 begin
  perform public.recruitment_copy_questions('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',array['cccccccc-cccc-4ccc-8ccc-cccccccccccc']::uuid[]);
  raise exception 'Denied question copying was allowed';
 exception when raise_exception then if sqlerrm <> 'Recruitment management access is required' then raise; end if; end;
 begin
  perform public.admin_set_role_action_restrictions('hr',array[]::text[]);
  raise exception 'Non-administrator changed action restrictions';
 exception when raise_exception then if sqlerrm <> 'Super administrator access required' then raise; end if; end;
 if public.governance_can_assign_role('broader') then raise exception 'Assignment deny was bypassed'; end if;
 status_row:=public.admin_set_staff('33333333-3333-4333-8333-333333333333','approved','limited');
 if status_row.status<>'approved' then raise exception 'Approval with unchanged role failed'; end if;
 begin
  perform public.admin_set_staff('33333333-3333-4333-8333-333333333333','approved','broader');
  raise exception 'Denied role assignment was allowed';
 exception when raise_exception then if sqlerrm <> 'You do not have permission to assign roles' then raise; end if; end;
 perform public.admin_save_role('new_custom','New custom role','',array['recruitment'],jsonb_build_object('recruitment','write'));
 begin
  perform public.admin_save_role('new_custom','Edited role','',array['recruitment'],jsonb_build_object('recruitment','write'));
  raise exception 'Denied role edit was allowed';
 exception when raise_exception then if sqlerrm <> 'You do not have permission to edit roles' then raise; end if; end;
 begin
  insert into public.recruitment_deletion_requests default values;
  raise exception 'Denied deletion request was allowed';
 exception when insufficient_privilege then null; when raise_exception then
  if sqlerrm <> 'You do not have permission to request application deletion' then raise; end if;
 end;
end $$;
reset role;
do $$ begin
 if exists(select 1 from public.role_action_restrictions h where h.role='hr' and not exists(select 1 from public.role_action_restrictions c where c.role='new_custom' and c.action=h.action)) then raise exception 'Created role did not inherit restrictions'; end if;
end $$;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array['recruitment.vacancy.delete']);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
set local role authenticated;
do $$ begin
 if public.governance_can_assign_role('broader') then raise exception 'Delegated role assignment exceeded caller task restrictions'; end if;
 if not public.governance_can_assign_role('limited') then raise exception 'A correctly restricted role should be assignable'; end if;
end $$;
reset role;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
do $$ begin
 begin
  perform public.admin_save_role_with_restrictions('atomic_test','Atomic test','',array['recruitment'],jsonb_build_object('recruitment','write'),array['not.a.real.action']);
  raise exception 'Unknown restriction accepted';
 exception when raise_exception then if sqlerrm <> 'Unknown action restriction' then raise; end if; end;
 if exists(select 1 from public.staff_roles where code='atomic_test') then raise exception 'Failed restrictions left a broad role behind'; end if;
 raise notice 'Task restrictions, anti-escalation and atomic role saves passed';
end $$;
rollback;
