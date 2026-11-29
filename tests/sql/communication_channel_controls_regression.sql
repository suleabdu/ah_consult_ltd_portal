-- Run against an isolated disposable PostgreSQL instance as superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
create function public.is_admin() returns boolean language sql stable as $$select current_setting('test.admin',true)='yes'$$;
create function public.can_write(text) returns boolean language sql stable as $$select current_setting('test.write',true)='yes'$$;
create function public.action_allowed(text) returns boolean language sql stable as $$select current_setting('test.action',true)='yes'$$;
create table public.staff(id uuid,full_name text);
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create table public.recruitment_applications(id uuid primary key,phone text,whatsapp_e164 text,whatsapp_opt_in_at timestamptz);
create table public.recruitment_deletion_requests(application_id uuid,status text);
create table public.communication_outbox(id bigint generated always as identity,channel text,status text,attempts int default 0,created_at timestamptz default now(),next_attempt_at timestamptz,last_attempt_at timestamptz,locked_by text,locked_at timestamptz,provider_status text,recipient text,subject text,message text,last_error text);
\ir ../../supabase/migrations/072_communication_channel_controls.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select set_config('test.admin','no',true);
do $$ begin
 begin perform public.communication_channel_settings();raise exception 'Non-admin read allowed'; exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
 begin perform public.communication_set_channels(false,false,false);raise exception 'Non-admin write allowed'; exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
 if has_function_privilege('authenticated','public.communication_channel_allowed(text)','EXECUTE') then raise exception 'Channel worker API exposed'; end if;
end $$;
select set_config('test.admin','yes',true);
insert into public.staff values('11111111-1111-4111-8111-111111111111','Admin');
insert into public.communication_outbox(channel,status,recipient,message,last_error) values('email','queued','private@example.test','secret message',null),('whatsapp','queued','+2348000000000','private message',null),('email','failed','private@example.test','secret message','provider secret');
select public.communication_set_channels(false,false,false);
do $$ declare data jsonb; begin
 data:=public.communication_channel_settings();
 if data->>'email_enabled'<>'false' or data->>'whatsapp_api_enabled'<>'false' or data->>'whatsapp_manual_enabled'<>'false' then raise exception 'Switch update failed'; end if;
 if data::text like '%private%' or data::text like '%secret%' then raise exception 'Private communication data exposed'; end if;
 if (select count(*) from public.claim_communication_jobs('test-worker',25))<>0 then raise exception 'Paused channels claimed jobs'; end if;
 if not exists(select 1 from public.audit_log where action='communication_channels_changed') then raise exception 'Missing audit record'; end if;
end $$;
select set_config('test.write','yes',true);
select set_config('test.action','yes',true);
insert into public.recruitment_applications(id,phone) values('22222222-2222-4222-8222-222222222222','08031234567');
do $$ begin
 begin perform public.recruitment_whatsapp_link_recipient('22222222-2222-4222-8222-222222222222');raise exception 'Disabled manual link allowed'; exception when raise_exception then if sqlerrm<>'Manual WhatsApp feedback is currently disabled by the administrator' then raise; end if; end;
end $$;
select public.communication_set_channels(true,false,true);
do $$ declare job public.communication_outbox%rowtype; begin
 select * into job from public.claim_communication_jobs('test-worker',1);
 if job.channel<>'email' or job.attempts<>1 then raise exception 'Enabled channel not claimed'; end if;
 perform public.communication_release_paused_job(job.id,'wrong-worker');
 if (select status from public.communication_outbox where id=job.id)<>'processing' then raise exception 'Another worker released job'; end if;
 perform public.communication_release_paused_job(job.id,'test-worker');
 if not exists(select 1 from public.communication_outbox where id=job.id and status='queued' and attempts=0) then raise exception 'Paused release did not restore job'; end if;
 if public.recruitment_whatsapp_link_recipient('22222222-2222-4222-8222-222222222222')->>'number'<>'2348031234567' then raise exception 'Allowed manual link failed'; end if;
end $$;
rollback;
