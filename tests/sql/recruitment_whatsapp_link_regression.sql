-- Run only in a new, disposable PostgreSQL database with a superuser.
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create table public.staff(id uuid primary key,full_name text,role text,status text);
create function public.can_write(text) returns boolean language sql stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role='hr' and status='approved') $$;
create function public.action_allowed(text) returns boolean language sql stable as $$ select current_setting('test.allow',true)='yes' $$;
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create table public.recruitment_applications(id uuid primary key,phone text,whatsapp_e164 text,whatsapp_opt_in_at timestamptz);
create table public.recruitment_deletion_requests(application_id uuid,status text);
insert into public.staff values('11111111-1111-4111-8111-111111111111','HR Example','hr','approved');
insert into public.recruitment_applications values
 ('22222222-2222-4222-8222-222222222222','08031234567',null,null),
 ('33333333-3333-4333-8333-333333333333','+44 7700 900123','+447700900123',now());
\ir ../../supabase/migrations/066_recruitment_whatsapp_link.sql
select set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
select set_config('test.allow','yes',true);
do $$
declare recipient jsonb;
begin
 recipient:=public.recruitment_whatsapp_link_recipient('22222222-2222-4222-8222-222222222222');
 if recipient->>'number'<>'2348031234567' or recipient->>'opted_in'<>'false' then raise exception 'Saved Nigerian number not normalized'; end if;
 recipient:=public.recruitment_whatsapp_link_recipient('33333333-3333-4333-8333-333333333333');
 if recipient->>'number'<>'447700900123' or recipient->>'opted_in'<>'true' then raise exception 'International number not normalized'; end if;
 if not exists(select 1 from public.audit_log where action='recruitment_whatsapp_link_prepared' and note not like '%08031234567%') then raise exception 'Preparation audit missing'; end if;
 perform set_config('test.allow','no',true);
 begin perform public.recruitment_whatsapp_link_recipient('22222222-2222-4222-8222-222222222222');raise exception 'Denied role was accepted';
 exception when raise_exception then if sqlerrm<>'You do not have permission to prepare WhatsApp feedback' then raise; end if; end;
 perform set_config('test.allow','yes',true);
 insert into public.recruitment_deletion_requests values('22222222-2222-4222-8222-222222222222','approved');
 begin perform public.recruitment_whatsapp_link_recipient('22222222-2222-4222-8222-222222222222');raise exception 'Approved deletion was ignored';
 exception when raise_exception then if sqlerrm<>'Feedback is unavailable while deletion is in progress' then raise; end if; end;
 update public.recruitment_applications set phone='not-a-phone' where id='33333333-3333-4333-8333-333333333333';
 update public.recruitment_applications set whatsapp_e164=null where id='33333333-3333-4333-8333-333333333333';
 begin perform public.recruitment_whatsapp_link_recipient('33333333-3333-4333-8333-333333333333');raise exception 'Invalid phone was accepted';
 exception when raise_exception then if sqlerrm<>'The saved phone number is not valid for an international WhatsApp link' then raise; end if; end;
 raise notice 'WhatsApp preparation permission, phone validation and deletion guards passed';
end $$;
rollback;
