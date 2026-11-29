-- Run only against a new disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create function public.can_read(text) returns boolean language sql stable as $$ select current_setting('test.allowed',true)='yes' $$;
create table public.recruitment_vacancies(id uuid primary key,title text);
create table public.recruitment_applications(id uuid primary key,vacancy_id uuid,full_name text);
create table public.audit_log(id bigint generated always as identity,action text,target text,created_at timestamptz default now());
create table public.communication_outbox(id bigint generated always as identity,channel text,subject text,created_at timestamptz default now(),sent_at timestamptz,delivered_at timestamptz,next_attempt_at timestamptz,attempts int,last_attempt_at timestamptz,status text,provider_status text,last_error text,metadata jsonb);
insert into public.recruitment_vacancies values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Architect');
insert into public.recruitment_applications values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Candidate');
insert into public.communication_outbox(channel,subject,sent_at,attempts,status,provider_status,last_error,metadata) values
 ('email','Interview update',now(),1,'sent','accepted',null,'{"source":"recruitment_feedback","application_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","bcc":["private@example.test"]}'),
 ('whatsapp','Interview',now(),1,'sent','delivered',null,'{"source":"recruitment_feedback","application_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}'),
 ('email','Issue',null,2,'queued','failed','secret private@example.test','{"source":"recruitment_feedback","application_id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}');
insert into public.audit_log(action,target) values('recruitment_whatsapp_link_prepared','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
\ir ../../supabase/migrations/067_recruitment_feedback_tracking.sql
do $$ begin
 begin perform public.recruitment_feedback_tracking(null,100);raise exception 'Anonymous tracking allowed';
 exception when raise_exception then if sqlerrm<>'Recruitment access required' then raise; end if; end;
end $$;
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select set_config('test.allowed','yes',true);
do $$ declare output jsonb; begin
 output:=public.recruitment_feedback_tracking(null,100);
 if jsonb_array_length(output)<>4 then raise exception 'Missing tracking events'; end if;
 if not output @> '[{"tracking_status":"accepted","channel":"email"}]'::jsonb then raise exception 'Email acceptance mislabeled'; end if;
 if not output @> '[{"tracking_status":"delivered","channel":"whatsapp"}]'::jsonb then raise exception 'WhatsApp delivery not shown'; end if;
 if not output @> '[{"tracking_status":"retrying"}]'::jsonb then raise exception 'Queued retry not shown'; end if;
 if not output @> '[{"tracking_status":"manual_unknown"}]'::jsonb then raise exception 'Manual link status not shown'; end if;
 if output::text like '%private@example.test%' or output::text like '%secret%' then raise exception 'Private provider data exposed'; end if;
 if has_function_privilege('anon','public.recruitment_feedback_tracking(uuid,integer)','EXECUTE') then raise exception 'Anonymous execute granted'; end if;
end $$;
rollback;
