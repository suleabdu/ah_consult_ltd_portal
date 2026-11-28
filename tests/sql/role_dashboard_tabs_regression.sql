-- Run only in a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create table public.staff_roles(code text primary key, name text);
create table public.staff(id uuid primary key, role text, full_name text);
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.staff where id=auth.uid() and role='administrator') $$;
create function public.staff_role() returns text language sql stable security definer as $$ select role from public.staff where id=auth.uid() $$;
create function public.admin_save_role_with_restrictions(p_code text,p_name text,p_description text,p_dashboard_modules text[],p_permissions jsonb,p_denied_actions text[])
returns public.staff_roles language plpgsql security definer as $$
declare result public.staff_roles%rowtype;
begin
 insert into public.staff_roles(code,name) values(p_code,p_name) on conflict(code) do update set name=excluded.name returning * into result;
 return result;
end $$;
insert into public.staff_roles values('administrator','Admin'),('hr','HR'),('viewer','Viewer');
insert into public.staff values ('11111111-1111-4111-8111-111111111111','administrator','Admin'),('22222222-2222-4222-8222-222222222222','hr','HR');
\ir ../../supabase/migrations/064_role_dashboard_tab_visibility.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_hidden_tabs('hr',array['admin.documents','hr.roles']);
do $$ begin
 if (select count(*) from public.role_dashboard_hidden_tabs where role='hr')<>2 then raise exception 'Hidden tabs were not saved'; end if;
 begin
  perform public.admin_save_role_with_dashboard_tabs('newrole','New role','',array[]::text[],'{}'::jsonb,array[]::text[],array['unknown.tab']);
  raise exception 'Invalid tab was accepted';
 exception when raise_exception then if sqlerrm<>'Unknown dashboard tab' then raise; end if; end;
 if exists(select 1 from public.staff_roles where code='newrole') then raise exception 'Role save did not roll back'; end if;
end $$;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 begin
  perform public.admin_set_role_hidden_tabs('hr',array[]::text[]);
  raise exception 'Non-admin changed hidden tabs';
 exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
end $$;
grant usage on schema public,auth to authenticated;
grant execute on function auth.uid(),public.is_admin(),public.staff_role() to authenticated;
set local role authenticated;
do $$ begin
 if (select count(*) from public.role_dashboard_hidden_tabs)<>2 then raise exception 'Role cannot read its own tab settings'; end if;
 if has_table_privilege('authenticated','public.role_dashboard_hidden_tabs','UPDATE') then raise exception 'Direct tab updates granted'; end if;
end $$;
reset role;
rollback;
