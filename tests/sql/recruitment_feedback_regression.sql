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
create table public.staff_roles(code text primary key);
create table public.staff(id uuid primary key,full_name text,role text,status text);
create function public.is_admin() returns boolean language sql stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role='administrator') $$;
create function public.can_write(text) returns boolean language sql stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role in ('administrator','hr')) $$;
create function public.can_read(text) returns boolean language sql stable as $$ select public.can_write($1) $$;
create table public.role_action_restrictions(role text references public.staff_roles(code), action text,primary key(role,action), constraint role_action_restrictions_action_check check(action in ('old')));
create function public.action_allowed(text) returns boolean language sql stable as $$ select not exists(select 1 from public.role_action_restrictions r join public.staff s on s.role=r.role where s.id=auth.uid() and r.action=$1) $$;
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create table public.recruitment_applications(id uuid primary key,vacancy_id uuid,guest_submission_id uuid,full_name text,email text,phone text);
create table public.recruitment_deletion_requests(application_id uuid,application_ref uuid,status text);
create table public.whatsapp_conversations(id uuid primary key,phone_e164 text,status text,last_inbound_at timestamptz);
create table public.communication_outbox(id bigint generated always as identity,channel text,recipient text,subject text,message text,status text default 'queued',created_at timestamptz default now(),sent_at timestamptz,metadata jsonb);
create function public.recruitment_submit_guest_application(p_vacancy uuid,p_application jsonb,p_upload_id uuid,p_submission_id uuid) returns jsonb language plpgsql as $$
declare existing uuid; created uuid:=gen_random_uuid(); begin
 select id into existing from public.recruitment_applications where guest_submission_id=p_submission_id;
 if found then return jsonb_build_object('id',existing,'replayed',true); end if;
 insert into public.recruitment_applications values(created,p_vacancy,p_submission_id,p_application->>'full_name',p_application->>'email',p_application->>'phone');
 return jsonb_build_object('id',created); end $$;
insert into public.staff_roles values('administrator'),('hr');
insert into public.staff values('11111111-1111-4111-8111-111111111111','Admin','administrator','approved'),('22222222-2222-4222-8222-222222222222','HR','hr','approved');
\ir ../../supabase/migrations/063_recruitment_feedback.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select public.admin_set_role_action_restrictions('hr',array['recruitment.feedback.whatsapp']);
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$
declare a jsonb; b jsonb; c jsonb; queued jsonb; repeated jsonb; job public.communication_outbox%rowtype;
begin
 a:=public.recruitment_submit_guest_application('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"full_name":"Applicant One","email":"one@example.org","phone":"08031234567","whatsapp_opt_in":true}',gen_random_uuid(),'aaaaaaaa-0000-4000-8000-000000000001');
 b:=public.recruitment_submit_guest_application('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"full_name":"Applicant Two","email":"two@example.org","phone":"2348031234567","whatsapp_opt_in":true}',gen_random_uuid(),'aaaaaaaa-0000-4000-8000-000000000002');
 c:=public.recruitment_submit_guest_application('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"full_name":"Applicant Three","email":"three@example.org","phone":"+2348031234567","whatsapp_opt_in":true}',gen_random_uuid(),'aaaaaaaa-0000-4000-8000-000000000003');
 if (select count(*) from public.recruitment_applications where whatsapp_e164='+2348031234567' and whatsapp_opt_in_at is not null)<>3 then raise exception 'WhatsApp number normalization failed'; end if;
 queued:=public.recruitment_queue_feedback((a->>'id')::uuid,'email','Role update','Thank you for applying.','HR team',array['team@example.org'],array['private@example.org'],'aaaaaaaa-0000-4000-8000-000000000004');
 repeated:=public.recruitment_queue_feedback((a->>'id')::uuid,'email','Role update','Thank you for applying.','HR team',array['team@example.org'],array['private@example.org'],'aaaaaaaa-0000-4000-8000-000000000004');
 if queued->>'id'<>repeated->>'id' or repeated->>'replayed'<>'true' then raise exception 'Feedback idempotency failed'; end if;
 select * into job from public.communication_outbox where id=(queued->>'id')::bigint;
 if job.metadata->'cc'<>'["team@example.org"]'::jsonb or job.metadata->'bcc'<>'["private@example.org"]'::jsonb or job.message not like '%HR team%' then raise exception 'Email recipients/signature not persisted'; end if;
 if public.recruitment_feedback_history((a->>'id')::uuid)::text like '%private@example.org%' then raise exception 'BCC leaked into feedback history'; end if;
 begin perform public.recruitment_queue_feedback((a->>'id')::uuid,'whatsapp','Role update','Thank you for applying.','HR team',null,null,gen_random_uuid());raise exception 'Denied WhatsApp feedback was queued';
 exception when raise_exception then if sqlerrm<>'You do not have permission for this communication channel' then raise; end if; end;
 insert into public.recruitment_deletion_requests values((a->>'id')::uuid,(a->>'id')::uuid,'pending');
 update public.recruitment_deletion_requests set status='approved' where application_id=(a->>'id')::uuid;
 if (select status from public.communication_outbox where id=job.id)<>'cancelled' then raise exception 'Deletion did not cancel queued feedback'; end if;
 raise notice 'Feedback recipient handling, opt-in, idempotency and deletion cancellation passed';
end $$;
rollback;
