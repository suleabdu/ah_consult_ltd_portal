-- Run only against a new, disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
grant usage on schema auth to authenticated;
create table public.staff_roles(code text primary key);
create table public.staff(id uuid primary key,full_name text,role text,status text,email text);
create function public.is_admin() returns boolean language sql security definer stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role='administrator' and status='approved') $$;
create function public.can_write(text) returns boolean language sql security definer stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role in ('administrator','hr') and status='approved') $$;
create table public.role_action_restrictions(role text references public.staff_roles(code),action text,primary key(role,action),constraint role_action_restrictions_action_check check(action in ('old')));
create function public.action_allowed(text) returns boolean language sql security definer stable as $$ select public.is_admin() or not exists(select 1 from public.role_action_restrictions r join public.staff s on s.role=r.role where s.id=auth.uid() and r.action=$1) $$;
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text,created_at timestamptz default now());
create table public.recruitment_applications(id uuid primary key);
create table public.recruitment_deletion_requests(application_id uuid,status text);
create table public.hr_activities(id uuid primary key,created_by uuid,title text);
alter table public.hr_activities enable row level security;
grant select,insert,update,delete on public.hr_activities to authenticated;
create policy hr_activities_read on public.hr_activities for select to authenticated using (true);
create table public.communication_outbox(user_id uuid,channel text,recipient text,subject text,message text,metadata jsonb);
insert into auth.users values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
insert into public.staff_roles values('administrator'),('hr'),('viewer');
insert into public.staff values('11111111-1111-4111-8111-111111111111','Admin','administrator','approved','admin@example.test'),('22222222-2222-4222-8222-222222222222','HR','hr','approved','hr@example.test'),('33333333-3333-4333-8333-333333333333','Viewer','viewer','approved','viewer@example.test');
insert into public.recruitment_applications values('aaaaaaaa-0000-4000-8000-000000000001'),('aaaaaaaa-0000-4000-8000-000000000002');
insert into public.hr_activities values('bbbbbbbb-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','Training');
\ir ../../supabase/migrations/065_recruitment_application_review.sql
do $$
declare answer jsonb;
begin
 perform set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
 perform public.admin_set_role_action_restrictions('hr',array['recruitment.application.reject','hr.activity.edit','hr.activity.delete','hr.activity.email_team']);
 perform set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
 answer:=public.recruitment_review_applications(array['aaaaaaaa-0000-4000-8000-000000000001'::uuid],'shortlist');
 if answer->>'updated'<>'1' or (select review_status from public.recruitment_applications where id='aaaaaaaa-0000-4000-8000-000000000001')<>'shortlisted' then raise exception 'Single shortlisting failed'; end if;
 answer:=public.recruitment_review_applications(array['aaaaaaaa-0000-4000-8000-000000000001'::uuid,'aaaaaaaa-0000-4000-8000-000000000002'::uuid],'shortlist');
 if answer->>'updated'<>'1' or (select count(*) from public.recruitment_applications where review_status='shortlisted')<>2 then raise exception 'Bulk shortlisting failed'; end if;
 begin perform public.recruitment_review_applications(array['aaaaaaaa-0000-4000-8000-000000000001'::uuid],'reject');raise exception 'Denied rejection was allowed';
 exception when raise_exception then if sqlerrm<>'You do not have permission to make this decision' then raise; end if; end;
 begin perform public.hr_email_team('Subject','A valid message');raise exception 'Denied team email was allowed';
 exception when raise_exception then if sqlerrm<>'HR communication access required' then raise; end if; end;
 if (select count(*) from public.audit_log where action='recruitment_application_reviewed')<>2 then raise exception 'Review audit history missing'; end if;
 if has_table_privilege('authenticated','public.recruitment_applications','UPDATE') then raise exception 'Applications must not be directly writable'; end if;
end $$;
set local role authenticated;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ declare n integer; begin
 update public.hr_activities set title='Changed' where id='bbbbbbbb-0000-4000-8000-000000000001';get diagnostics n=row_count;if n<>0 then raise exception 'Denied HR activity edit was allowed'; end if;
 delete from public.hr_activities where id='bbbbbbbb-0000-4000-8000-000000000001';get diagnostics n=row_count;if n<>0 then raise exception 'Denied HR activity delete was allowed'; end if;
end $$;
reset role;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array[]::text[]);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ declare answer jsonb; begin
 answer:=public.recruitment_review_applications(array['aaaaaaaa-0000-4000-8000-000000000001'::uuid,'aaaaaaaa-0000-4000-8000-000000000002'::uuid],'reject');
 if answer->>'updated'<>'2' or (select count(*) from public.recruitment_applications where review_status='rejected')<>2 then raise exception 'Bulk rejection failed'; end if;
 insert into public.recruitment_deletion_requests values('aaaaaaaa-0000-4000-8000-000000000001','approved');
 begin perform public.recruitment_review_applications(array['aaaaaaaa-0000-4000-8000-000000000001'::uuid],'shortlist');raise exception 'Approved deletion was reviewed';
 exception when raise_exception then if sqlerrm<>'An application is being permanently deleted and cannot be reviewed' then raise; end if; end;
end $$;
rollback;
\echo PASS recruitment review decisions, audit, and HR action restrictions
