-- Authorize preparation of a manual WhatsApp chat for an existing applicant.
-- The message remains in the browser; this RPC never sends a message.
create or replace function public.recruitment_whatsapp_link_recipient(p_application uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare applicant public.recruitment_applications%rowtype; number text; who text;
begin
 if auth.uid() is null or not public.can_write('recruitment') or not public.action_allowed('recruitment.feedback.whatsapp') then
   raise exception 'You do not have permission to prepare WhatsApp feedback';
 end if;
 select * into applicant from public.recruitment_applications where id=p_application;
 if not found then raise exception 'Application not found'; end if;
 if exists(select 1 from public.recruitment_deletion_requests where application_id=p_application and status='approved') then
   raise exception 'Feedback is unavailable while deletion is in progress';
 end if;
 number:=regexp_replace(coalesce(nullif(trim(applicant.whatsapp_e164),''),trim(applicant.phone),''),'[[:space:]().-]','','g');
 if number ~ '^0[789][01][0-9]{8}$' then number:='234'||substring(number from 2);
 elsif number ~ '^234[789][01][0-9]{8}$' then null;
 elsif number ~ '^[+][1-9][0-9]{7,14}$' then number:=substring(number from 2);
 else raise exception 'The saved phone number is not valid for an international WhatsApp link'; end if;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(who,'Staff'),'recruitment_whatsapp_link_prepared',p_application::text,'Manual WhatsApp chat prepared; sending is not confirmed');
 return jsonb_build_object('number',number,'opted_in',applicant.whatsapp_opt_in_at is not null);
end $$;
revoke all on function public.recruitment_whatsapp_link_recipient(uuid) from public,anon;
grant execute on function public.recruitment_whatsapp_link_recipient(uuid) to authenticated;
