-- Run only against a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
create schema storage;
grant usage on schema storage to authenticated;
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
grant execute on function storage.foldername(text) to authenticated;
create table public.staff_roles(code text primary key,name text,description text,is_system boolean default false,dashboard_modules text[],updated_at timestamptz default now());
create table public.staff(id uuid primary key,role text,status text,full_name text);
create table public.role_permissions(role text,module text,level text,primary key(role,module),constraint role_permissions_module_check check (module in ('media')));
create table public.role_action_restrictions(role text,action text);
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create function public.staff_role() returns text language sql stable security definer as $$ select role from public.staff where id=auth.uid() and status='approved' $$;
create function public.is_admin() returns boolean language sql stable security definer as $$ select coalesce(public.staff_role()='administrator',false) $$;
create function public.perm(text) returns text language sql stable security definer as $$ select case when public.is_admin() then 'write' else coalesce((select level from public.role_permissions where role=public.staff_role() and module=$1),'none') end $$;
create function public.can_write(text) returns boolean language sql stable security definer as $$ select public.perm($1)='write' $$;
create function public.action_allowed(text) returns boolean language sql stable as $$ select true $$;
create function public.governance_role_within_scope(text) returns boolean language sql stable as $$ select false $$;
create table public.site_settings(key text primary key,value jsonb,updated_by uuid);
alter table public.site_settings enable row level security;
grant select on public.site_settings to anon,authenticated;
grant insert,update,delete on public.site_settings to authenticated;
create policy ss_write on public.site_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to authenticated;
create policy site_assets_read on storage.objects for select to authenticated using (bucket_id='site-assets');
create policy site_assets_admin on storage.objects for all to authenticated using (public.is_admin()) with check (public.is_admin());
insert into public.staff_roles(code,name,is_system) values ('operations','Operations',true),('hr','HR',true),('administrator','Administrator',true);
insert into public.staff values ('11111111-1111-4111-8111-111111111111','administrator','approved','Admin'),('22222222-2222-4222-8222-222222222222','operations','approved','Ops'),('33333333-3333-4333-8333-333333333333','hr','approved','HR');
insert into public.site_settings values ('theme','{}',null),('official_website','{}',null),('contacts','{"emails":["help@example.test"]}',null);
\ir ../../supabase/migrations/069_website_settings_delegation.sql
-- Grant by the real role-save path, preserving default no-access beforehand.
do $$ begin
 if (select level from public.role_permissions where role='operations' and module='website_settings') <> 'none' then raise exception 'Unexpected automatic delegation'; end if;
end $$;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_save_role('operations','Operations','',array['website_settings'],'{"website_settings":"write"}');
do $$ begin
 begin
  perform public.admin_save_role('hr','HR','',array['website_settings'],'{"website_settings":"write"}');
  raise exception 'Non-operations grant accepted';
 exception when raise_exception then if sqlerrm<>'Website settings can only be assigned to Operations' then raise; end if; end;
end $$;
set local role authenticated;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
update public.site_settings set value='{"primary":"#123456"}',updated_by=auth.uid() where key='theme';
insert into storage.objects values ('site-assets','branding/logo.png'),('site-assets','images/hero.jpg');
do $$ declare n int; begin
 update public.site_settings set value='{"website":"bad"}',updated_by=auth.uid() where key='official_website'; get diagnostics n=row_count;
 if n<>0 then raise exception 'Operations changed protected settings'; end if;
 begin insert into storage.objects values ('site-assets','gallery/one.jpg');raise exception 'Website permission enabled gallery uploads'; exception when insufficient_privilege then null; end;
 begin insert into storage.objects values ('private','branding/logo.png');raise exception 'Website permission enabled private bucket uploads'; exception when insufficient_privilege then null; end;
 begin insert into public.site_settings values ('payments','{}',auth.uid());raise exception 'Website permission enabled payment settings'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.role_permissions set level='read' where role='operations' and module='website_settings';
set local role authenticated;
do $$ declare n int; begin
 update public.site_settings set value='{}',updated_by=auth.uid() where key='theme';get diagnostics n=row_count;
 if n<>0 then raise exception 'Read-only operations could write'; end if;
 begin insert into storage.objects values ('site-assets','images/readonly.jpg');raise exception 'Read-only operations could upload'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 if not exists(select 1 from public.site_settings where key='contacts') then raise exception 'Public contacts are unavailable'; end if;
 if exists(select 1 from public.site_settings where key='official_website') then raise exception 'Private operational setting exposed'; end if;
end $$;
rollback;
