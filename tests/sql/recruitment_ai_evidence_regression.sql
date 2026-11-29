-- Run only against a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create table public.staff_roles(code text primary key);
create table public.staff(id uuid primary key,role text,full_name text);
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.staff where id=auth.uid() and role='administrator') $$;
create function public.can_write(text) returns boolean language sql stable security definer as $$ select exists(select 1 from public.staff where id=auth.uid() and role in ('administrator','hr')) $$;
create table public.role_action_restrictions(role text references public.staff_roles(code),action text,primary key(role,action),constraint role_action_restrictions_action_check check(action in ('old')));
create function public.action_allowed(text) returns boolean language sql stable security definer as $$ select public.is_admin() or not exists(select 1 from public.role_action_restrictions r join public.staff s on s.role=r.role where s.id=auth.uid() and r.action=$1) $$;
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text,created_at timestamptz default now());
create table public.recruitment_applications(id uuid primary key,vacancy_id uuid);
create table public.recruitment_deletion_requests(application_id uuid,status text);
insert into public.staff_roles values('administrator'),('hr');
insert into public.staff values('11111111-1111-4111-8111-111111111111','administrator','Admin'),('22222222-2222-4222-8222-222222222222','hr','HR');
insert into public.recruitment_applications values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
\ir ../../supabase/migrations/068_recruitment_ai_evidence.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array['recruitment.ai_review']);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 begin
  perform public.recruitment_record_ai_evidence_request('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  raise exception 'Denied AI review was accepted';
 exception when raise_exception then if sqlerrm<>'You do not have permission to request an AI evidence summary' then raise; end if; end;
 if has_function_privilege('anon','public.recruitment_record_ai_evidence_request(uuid,uuid)','EXECUTE') then raise exception 'Anonymous AI access was granted'; end if;
end $$;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array[]::text[]);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
select public.recruitment_record_ai_evidence_request('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
do $$ begin
 if not exists(select 1 from public.audit_log where action='recruitment_ai_evidence_requested' and target='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'AI request was not audited'; end if;
end $$;
insert into public.recruitment_deletion_requests values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approved');
do $$ begin
 begin
  perform public.recruitment_record_ai_evidence_request('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  raise exception 'Deleting application was reviewed';
 exception when raise_exception then if sqlerrm<>'The application is being deleted' then raise; end if; end;
end $$;
rollback;
