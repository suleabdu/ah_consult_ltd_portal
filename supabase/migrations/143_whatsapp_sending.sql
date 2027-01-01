-- V20.47: WhatsApp messages go out on their own. The sender used to wake only for emails.
alter table public.whatsapp_provider_settings add column if not exists number_label text, add column if not exists checked_at timestamptz;

create or replace function public.whatsapp_ready() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.whatsapp_provider_settings where id and enabled and access_token_enc is not null and phone_number_id is not null)
$$;
revoke all on function public.whatsapp_ready() from public, anon, authenticated;
grant execute on function public.whatsapp_ready() to service_role;

-- As in 126, and WhatsApp messages wait, without using up their tries, until WhatsApp is on.
create or replace function public.claim_communication_jobs(p_worker text, p_limit int default 25)
returns setof public.communication_outbox language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if p_worker is null or length(trim(p_worker)) < 8 then raise exception 'Invalid worker id'; end if;
 return query with picked as (
  select id from public.communication_outbox where status in ('queued','failed')
   and (next_attempt_at is null or next_attempt_at <= now()) and attempts < 8
   and (channel <> 'email' or (public.email_sender_ready() and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days')))
   and (channel <> 'whatsapp' or public.whatsapp_ready())
   and public.communication_channel_allowed(channel)
  order by created_at for update skip locked limit greatest(1, least(coalesce(p_limit, 25), 100))
 ) update public.communication_outbox q set status = 'processing', attempts = q.attempts + 1, last_attempt_at = now(), locked_by = p_worker, locked_at = now() from picked where q.id = picked.id returning q.*;
end $$;
revoke all on function public.claim_communication_jobs(text, integer) from public, anon, authenticated;
grant execute on function public.claim_communication_jobs(text, integer) to service_role;

-- Every minute: wake the worker when an email or a WhatsApp message can really go out.
create or replace function public.communication_kick() returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.communication_worker_key%rowtype; mail boolean; wa boolean;
begin
  select * into k from public.communication_worker_key where id;
  if k.url is null then return false; end if;
  mail := public.email_sender_ready() and public.communication_channel_allowed('email');
  wa := public.whatsapp_ready() and public.communication_channel_allowed('whatsapp');
  if not mail and not wa then return false; end if;
  -- A run that was cut off leaves its messages marked as being sent. After 15 minutes they are tried again.
  update public.communication_outbox set status = 'failed', next_attempt_at = now(), locked_by = null, locked_at = null, last_error = 'The sending was interrupted.'
    where ((channel = 'email' and mail) or (channel = 'whatsapp' and wa)) and status = 'processing' and locked_at < now() - interval '15 minutes';
  if not exists (select 1 from public.communication_outbox where status in ('queued', 'failed') and attempts < 8 and coalesce(next_attempt_at, now()) <= now()
    and ((channel = 'whatsapp' and wa) or (channel = 'email' and mail and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days')))) then return false; end if;
  perform net.http_post(url := k.url, body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'X-Worker-Key', k.token), timeout_milliseconds := 5000);
  return true;
end $$;
revoke all on function public.communication_kick() from public, anon, authenticated;

-- Brevo with an API key, next to the platforms of 126 and 133.
alter table public.email_sender drop constraint if exists email_sender_provider_check;
alter table public.email_sender add constraint email_sender_provider_check check (provider in ('gmail', 'smtp', 'resend', 'brevo'));

-- A person who opens an account is told so by email, through the sender in Settings. Accounts that the office opens are marked, and have their own message.
-- The words are fixed: nothing that was typed into the form is repeated to an address that may not be theirs.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles(id,full_name,phone,email)
  values(new.id,new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'phone',new.email)
  on conflict (id) do update set email=excluded.email;
  if nullif(trim(coalesce(new.email,'')),'') is not null and not coalesce(new.raw_user_meta_data ?| array['created_from','manual_import','own_message'], false) then
    begin
      insert into public.communication_outbox(user_id,channel,recipient,subject,message,metadata)
      values(new.id,'email',new.email,'Your AH Student Hub account is ready',
        'An account was opened at the AH Student Hub with this email address. Sign in with this address and the password you chose. If you did not open it, please tell the office.',
        jsonb_build_object('source','account_created'));
    exception when others then raise warning 'account email was not queued: %', sqlstate; end;
  end if;
  return new;
end $$;
