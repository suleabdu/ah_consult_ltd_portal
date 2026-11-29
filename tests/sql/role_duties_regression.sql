-- Run against a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create table public.staff_roles(code text primary key,name text,is_system boolean default false,updated_at timestamptz default now());
create table public.staff(id uuid primary key,role text,full_name text);
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create function public.staff_role() returns text language sql stable security definer as $$ select role from public.staff where id=auth.uid() $$;
create function public.is_admin() returns boolean language sql stable security definer as $$ select coalesce(public.staff_role()='administrator',false) $$;
create function public.can_write(text) returns boolean language sql stable security definer as $$ select coalesce(public.staff_role()='hr',false) $$;
create function public.action_allowed(text) returns boolean language sql stable security definer as $$ select coalesce(current_setting('test.deny_edit',true),'')<>'yes' $$;
create function public.governance_role_within_scope(text) returns boolean language sql stable as $$ select $1='custom' $$;
create function public.admin_save_role_with_dashboard_tabs(text,text,text,text[],jsonb,text[],text[]) returns public.staff_roles language plpgsql as $$
declare r public.staff_roles%rowtype; begin if not public.is_admin() then raise exception 'Super administrator access required'; end if; update public.staff_roles set name=$2 where code=$1 returning * into r; return r; end $$;
create function public.admin_save_role(text,text,text,text[],jsonb) returns public.staff_roles language plpgsql as $$
declare r public.staff_roles%rowtype; begin if not public.can_write('governance_roles') then raise exception 'Role management access required'; end if; update public.staff_roles set name=$2 where code=$1 returning * into r; return r; end $$;
insert into public.staff_roles(code,name,is_system) values('administrator','Administrator',true),('hr','Human Resources',true),('custom','Custom',false),('outside','Outside',false);
insert into public.staff values('11111111-1111-4111-8111-111111111111','administrator','Admin'),('22222222-2222-4222-8222-222222222222','hr','HR'),('33333333-3333-4333-8333-333333333333','outside','Other');
\ir ../../supabase/migrations/070_role_duties.sql
do $$ begin
 if not exists(select 1 from public.staff_roles where code='hr' and length(duties)>100 and length(dashboard_highlight)>0) then raise exception 'Default profile missing'; end if;
 if has_function_privilege('anon','public.admin_set_role_profile(text,text,text)','EXECUTE') or has_function_privilege('authenticated','public.role_profile_update_internal(text,text,text)','EXECUTE') then raise exception 'Private profile update was exposed'; end if;
end $$;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
select public.admin_set_role_profile('custom','Manage approved tasks','Support the team');
do $$ begin
 begin perform public.admin_set_role_profile('administrator','x','y'); raise exception 'Protected role was editable';
 exception when raise_exception then if sqlerrm<>'This role requires an administrator to change it' then raise; end if; end;
 begin perform public.admin_set_role_profile('outside','x','y'); raise exception 'Out-of-scope role was editable';
 exception when raise_exception then if sqlerrm<>'This role requires an administrator to change it' then raise; end if; end;
end $$;
select set_config('test.deny_edit','yes',true);
do $$ begin
 begin perform public.admin_set_role_profile('custom','x','y'); raise exception 'Denied edit was accepted';
 exception when raise_exception then if sqlerrm<>'You do not have permission to edit roles' then raise; end if; end;
end $$;
select set_config('test.deny_edit','',true);
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
do $$ begin
 begin perform public.admin_save_role_with_profile('custom','Changed','',array[]::text[],'{}',array[]::text[],array[]::text[],repeat('x',4001),''); raise exception 'Invalid profile was saved';
 exception when raise_exception then if sqlerrm<>'Role profile is too long' then raise; end if; end;
 if (select name from public.staff_roles where code='custom')<>'Custom' then raise exception 'Role changed despite failed profile'; end if;
end $$;
select public.admin_set_role_profile('administrator','Administer the system','Guide the organisation');
do $$ begin
 if not exists(select 1 from public.audit_log where action='staff_role_profile_updated' and target='administrator') then raise exception 'Profile update was not audited'; end if;
end $$;
rollback;
