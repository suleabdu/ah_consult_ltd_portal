-- Run only in a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
create table public.staff(id uuid primary key,role text,status text,full_name text);
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create function public.is_admin() returns boolean language sql stable security definer as $$
 select exists(select 1 from public.staff where id=auth.uid() and role='administrator' and status='approved') $$;
insert into public.staff values ('11111111-1111-4111-8111-111111111111','administrator','approved','Admin'),('22222222-2222-4222-8222-222222222222','hr','approved','HR');
\ir ../../supabase/migrations/071_recruitment_ai_runtime_settings.sql
do $$ begin
 if public.recruitment_ai_runtime_settings() <> '{"enabled":false,"model":null}'::jsonb then raise exception 'AI must start disabled'; end if;
 if has_table_privilege('authenticated','public.recruitment_ai_settings','SELECT') then raise exception 'Direct AI settings read exposed'; end if;
 if has_table_privilege('authenticated','public.recruitment_ai_settings','UPDATE') then raise exception 'Direct AI settings write exposed'; end if;
 if has_function_privilege('anon','public.admin_get_recruitment_ai_settings()','EXECUTE') then raise exception 'Anonymous admin access'; end if;
 if has_function_privilege('authenticated','public.recruitment_ai_runtime_settings()','EXECUTE') then raise exception 'Runtime function exposed to staff'; end if;
 if not has_function_privilege('service_role','public.recruitment_ai_runtime_settings()','EXECUTE') then raise exception 'Service role cannot read runtime setting'; end if;
end $$;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 begin perform public.admin_get_recruitment_ai_settings();raise exception 'HR read AI settings'; exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
 begin perform public.admin_set_recruitment_ai_settings(true,'model');raise exception 'HR changed AI settings'; exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
 begin perform public.admin_reset_recruitment_ai_settings();raise exception 'HR reset AI settings'; exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
end $$;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
do $$ declare v jsonb; begin
 begin perform public.admin_set_recruitment_ai_settings(true,null);raise exception 'Enabled without model'; exception when raise_exception then if sqlerrm<>'Choose a server-approved model before enabling AI review' then raise; end if; end;
 begin perform public.admin_set_recruitment_ai_settings(true,'https://evil.example');raise exception 'Bad model accepted'; exception when raise_exception then if sqlerrm<>'Enter a valid model identifier' then raise; end if; end;
 v:=public.admin_set_recruitment_ai_settings(true,'model-1');if v<>'{"enabled":true,"model":"model-1"}'::jsonb then raise exception 'Setting did not persist'; end if;
 if public.admin_get_recruitment_ai_settings()<>v then raise exception 'Admin cannot read setting'; end if;
 if not exists(select 1 from public.audit_log where action='recruitment_ai_settings_changed' and target='recruitment_ai') then raise exception 'Setting change was not audited'; end if;
 v:=public.admin_reset_recruitment_ai_settings();if v<>'{"enabled":false,"model":null}'::jsonb then raise exception 'Reset did not disable and clear model'; end if;
end $$;
rollback;
