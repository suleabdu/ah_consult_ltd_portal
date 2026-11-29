-- Super-administrator channel switches. Existing installations retain their
-- existing availability; switches only govern this application's worker and
-- its manual applicant-feedback link, not Supabase Auth or visitor-initiated links.
create table if not exists public.communication_channel_controls (
 id boolean primary key default true check (id),
 email_enabled boolean not null default true,
 whatsapp_api_enabled boolean not null default true,
 whatsapp_manual_enabled boolean not null default true,
 updated_at timestamptz not null default now(),
 updated_by uuid
);
alter table public.communication_channel_controls enable row level security;
revoke all on public.communication_channel_controls from public,anon,authenticated;
insert into public.communication_channel_controls(id) values (true) on conflict (id) do nothing;

create or replace function public.communication_channel_allowed(p_channel text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce((select case p_channel when 'email' then email_enabled when 'whatsapp' then whatsapp_api_enabled when 'whatsapp_manual' then whatsapp_manual_enabled when 'sms' then true else false end from public.communication_channel_controls where id=true),false)
$$;
revoke all on function public.communication_channel_allowed(text) from public,anon,authenticated;
grant execute on function public.communication_channel_allowed(text) to service_role;

create or replace function public.communication_channel_settings()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare controls public.communication_channel_controls%rowtype; counts jsonb; failures jsonb;
begin
 if auth.uid() is null or public.is_admin() is not true then raise exception 'Super administrator access required'; end if;
 select * into controls from public.communication_channel_controls where id=true;
 if not found then raise exception 'Channel controls unavailable'; end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.channel,c.status),'[]'::jsonb) into counts
 from (select channel,status,count(*)::int as count from public.communication_outbox group by channel,status) c;
 select coalesce(jsonb_agg(to_jsonb(f) order by f.last_attempt_at desc nulls last),'[]'::jsonb) into failures
 from (select channel,case when status='sent' then 'delivery_failed' else status end as status,created_at,last_attempt_at from public.communication_outbox where status='failed' or (status='sent' and provider_status='failed') order by coalesce(last_attempt_at,created_at) desc limit 25) f;
 return jsonb_build_object('email_enabled',controls.email_enabled,'whatsapp_api_enabled',controls.whatsapp_api_enabled,'whatsapp_manual_enabled',controls.whatsapp_manual_enabled,'queue_counts',counts,'recent_failures',failures);
end $$;
revoke all on function public.communication_channel_settings() from public,anon;
grant execute on function public.communication_channel_settings() to authenticated;

create or replace function public.communication_set_channels(p_email_enabled boolean,p_whatsapp_api_enabled boolean,p_whatsapp_manual_enabled boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare who text;
begin
 if auth.uid() is null or public.is_admin() is not true then raise exception 'Super administrator access required'; end if;
 if p_email_enabled is null or p_whatsapp_api_enabled is null or p_whatsapp_manual_enabled is null then raise exception 'All channel choices are required'; end if;
 update public.communication_channel_controls set email_enabled=p_email_enabled,whatsapp_api_enabled=p_whatsapp_api_enabled,whatsapp_manual_enabled=p_whatsapp_manual_enabled,updated_at=now(),updated_by=auth.uid() where id=true;
 if not found then raise exception 'Channel controls unavailable'; end if;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note) values(auth.uid(),coalesce(who,'Administrator'),'communication_channels_changed','channel_controls',jsonb_build_object('email',p_email_enabled,'whatsapp_api',p_whatsapp_api_enabled,'whatsapp_manual',p_whatsapp_manual_enabled)::text);
end $$;
revoke all on function public.communication_set_channels(boolean,boolean,boolean) from public,anon;
grant execute on function public.communication_set_channels(boolean,boolean,boolean) to authenticated;

-- Paused jobs stay queued without consuming retry attempts. SMS is unchanged.
create or replace function public.claim_communication_jobs(p_worker text,p_limit int default 25)
returns setof public.communication_outbox language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_worker is null or length(trim(p_worker))<8 then raise exception 'Invalid worker id'; end if;
 return query with picked as (
  select id from public.communication_outbox where status in ('queued','failed')
   and (next_attempt_at is null or next_attempt_at<=now()) and attempts<8
   and public.communication_channel_allowed(channel)
  order by created_at for update skip locked limit greatest(1,least(coalesce(p_limit,25),100))
 ) update public.communication_outbox q set status='processing',attempts=q.attempts+1,last_attempt_at=now(),locked_by=p_worker,locked_at=now() from picked where q.id=picked.id returning q.*;
end $$;
revoke all on function public.claim_communication_jobs(text,integer) from public,anon,authenticated;
grant execute on function public.claim_communication_jobs(text,integer) to service_role;

create or replace function public.communication_release_paused_job(p_id bigint,p_worker text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.communication_outbox set status='queued',attempts=greatest(attempts-1,0),locked_by=null,locked_at=null where id=p_id and status='processing' and locked_by=p_worker;
end $$;
revoke all on function public.communication_release_paused_job(bigint,text) from public,anon,authenticated;
grant execute on function public.communication_release_paused_job(bigint,text) to service_role;

create or replace function public.recruitment_whatsapp_link_recipient(p_application uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare applicant public.recruitment_applications%rowtype; number text; who text;
begin
 if auth.uid() is null or public.can_write('recruitment') is not true or public.action_allowed('recruitment.feedback.whatsapp') is not true then raise exception 'You do not have permission to prepare WhatsApp feedback'; end if;
 if not public.communication_channel_allowed('whatsapp_manual') then raise exception 'Manual WhatsApp feedback is currently disabled by the administrator'; end if;
 select * into applicant from public.recruitment_applications where id=p_application;
 if not found then raise exception 'Application not found'; end if;
 if exists(select 1 from public.recruitment_deletion_requests where application_id=p_application and status='approved') then raise exception 'Feedback is unavailable while deletion is in progress'; end if;
 number:=regexp_replace(coalesce(nullif(trim(applicant.whatsapp_e164),''),trim(applicant.phone),''),'[[:space:]().-]','','g');
 if number ~ '^0[789][01][0-9]{8}$' then number:='234'||substring(number from 2);
 elsif number ~ '^234[789][01][0-9]{8}$' then null;
 elsif number ~ '^[+][1-9][0-9]{7,14}$' then number:=substring(number from 2);
 else raise exception 'The saved phone number is not valid for an international WhatsApp link'; end if;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note) values(auth.uid(),coalesce(who,'Staff'),'recruitment_whatsapp_link_prepared',p_application::text,'Manual WhatsApp chat prepared; sending is not confirmed');
 return jsonb_build_object('number',number,'opted_in',applicant.whatsapp_opt_in_at is not null);
end $$;
revoke all on function public.recruitment_whatsapp_link_recipient(uuid) from public,anon;
grant execute on function public.recruitment_whatsapp_link_recipient(uuid) to authenticated;
