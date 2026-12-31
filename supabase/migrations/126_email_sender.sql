-- V20.36: an administrator sets the email sender in Settings, and waiting messages go out every minute.
-- The password is encrypted by the admin-settings function before it is stored; no signed-in user can read this table.
-- The column has a name that backup downloads already leave out (114).
create table if not exists public.email_sender (
  id boolean primary key default true check (id),
  provider text not null check (provider in ('gmail', 'smtp', 'resend')),
  host text, username text,
  from_email text not null, from_name text not null,
  access_token_enc text, secret_hint text not null default '',
  active boolean not null default false,
  tested_at timestamptz not null default now(), tested_to text not null default '',
  last_error text, last_error_at timestamptz, paused_until timestamptz,
  updated_at timestamptz not null default now(), updated_by uuid
);
alter table public.email_sender enable row level security;
revoke all on public.email_sender from public, anon, authenticated;
grant all on public.email_sender to service_role;

-- How the every-minute job reaches the worker. The key only allows "send what is waiting" and nothing else.
create table if not exists public.communication_worker_key (
  id boolean primary key default true check (id),
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), url text
);
alter table public.communication_worker_key enable row level security;
revoke all on public.communication_worker_key from public, anon, authenticated;
grant select, insert, update on public.communication_worker_key to service_role;
insert into public.communication_worker_key(id) values (true) on conflict (id) do nothing;

create or replace function public.communication_worker_allowed(p_token text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(length(p_token) = 64 and exists (select 1 from public.communication_worker_key where token = p_token), false)
$$;
revoke all on function public.communication_worker_allowed(text) from public, anon, authenticated;
grant execute on function public.communication_worker_allowed(text) to service_role;

create or replace function public.email_sender_ready() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.email_sender where active and access_token_enc is not null and coalesce(paused_until, now()) <= now())
$$;
revoke all on function public.email_sender_ready() from public, anon, authenticated;
grant execute on function public.email_sender_ready() to service_role;

-- As in 113, and emails are only taken while a tested sender is on.
create or replace function public.claim_communication_jobs(p_worker text, p_limit int default 25)
returns setof public.communication_outbox language plpgsql security definer set search_path = public, pg_temp as $$
begin
 if p_worker is null or length(trim(p_worker)) < 8 then raise exception 'Invalid worker id'; end if;
 return query with picked as (
  select id from public.communication_outbox where status in ('queued','failed')
   and (next_attempt_at is null or next_attempt_at <= now()) and attempts < 8
   and (channel <> 'email' or (public.email_sender_ready() and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days')))
   and public.communication_channel_allowed(channel)
  order by created_at for update skip locked limit greatest(1, least(coalesce(p_limit, 25), 100))
 ) update public.communication_outbox q set status = 'processing', attempts = q.attempts + 1, last_attempt_at = now(), locked_by = p_worker, locked_at = now() from picked where q.id = picked.id returning q.*;
end $$;
revoke all on function public.claim_communication_jobs(text, integer) from public, anon, authenticated;
grant execute on function public.claim_communication_jobs(text, integer) to service_role;

-- Every minute: wake the worker, but only when an email can really go out.
create or replace function public.communication_kick() returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.communication_worker_key%rowtype;
begin
  select * into k from public.communication_worker_key where id;
  if k.url is null or not public.email_sender_ready() or not public.communication_channel_allowed('email') then return false; end if;
  -- A run that was cut off leaves its emails marked as being sent. After 15 minutes they are tried again.
  update public.communication_outbox set status = 'failed', next_attempt_at = now(), locked_by = null, locked_at = null, last_error = 'The sending was interrupted.'
    where channel = 'email' and status = 'processing' and locked_at < now() - interval '15 minutes';
  if not exists (select 1 from public.communication_outbox where channel = 'email' and status in ('queued', 'failed') and attempts < 8 and coalesce(next_attempt_at, now()) <= now()
    and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days')) then return false; end if;
  perform net.http_post(url := k.url, body := '{}'::jsonb, headers := jsonb_build_object('Content-Type', 'application/json', 'X-Worker-Key', k.token), timeout_milliseconds := 5000);
  return true;
end $$;
revoke all on function public.communication_kick() from public, anon, authenticated;

-- What Settings shows. The password is never returned.
create or replace function public.email_sender_get() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Super administrator access required'; end if;
  return jsonb_build_object(
    'sender', (select jsonb_build_object('provider', provider, 'host', host, 'username', username, 'from_email', from_email, 'from_name', from_name, 'secret_hint', secret_hint, 'active', active,
      'tested_at', tested_at, 'tested_to', tested_to, 'last_error', last_error, 'last_error_at', last_error_at) from public.email_sender where id),
    'allowed', public.communication_channel_allowed('email'),
    'waiting', (select count(*) from public.communication_outbox where channel = 'email' and status = 'queued' and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days')),
    'last_sent', (select max(sent_at) from public.communication_outbox where channel = 'email' and status = 'sent'));
end $$;
revoke all on function public.email_sender_get() from public, anon;
grant execute on function public.email_sender_get() to authenticated;

-- Turn the tested sender on. Messages already waiting are sent or cancelled, as the administrator chooses.
create or replace function public.email_sender_start(p_waiting text, p_expected int) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare ids bigint[]; n int;
begin
  if auth.uid() is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Super administrator access required'; end if;
  if not exists (select 1 from public.email_sender where id and access_token_enc is not null) then raise exception using errcode = 'P0002', message = 'Set up the email sender first.'; end if;
  if p_waiting is null or p_waiting not in ('send', 'cancel') then raise exception using errcode = '22023', message = 'Choose send or cancel.'; end if;
  select array_agg(w.id), count(*) into ids, n from (select id from public.communication_outbox
    where channel = 'email' and status = 'queued' and (attempts > 0 or released_at is not null or created_at > now() - interval '7 days') for update) w;
  if n is distinct from coalesce(p_expected, 0) then raise exception using errcode = '40001', message = 'The list has changed. Look at it again before you decide.'; end if;
  if p_waiting = 'cancel' then update public.communication_outbox set status = 'cancelled', last_error = 'Cancelled by administrator' where id = any(ids); end if;
  update public.email_sender set active = true, paused_until = null, last_error = null, last_error_at = null, updated_at = now(), updated_by = auth.uid() where id;
  update public.communication_channel_controls set email_enabled = true, updated_at = now(), updated_by = auth.uid() where id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'email_sender_started', (select from_email from public.email_sender where id), n || ' waiting: ' || p_waiting);
  return n;
end $$;
revoke all on function public.email_sender_start(text, int) from public, anon;
grant execute on function public.email_sender_start(text, int) to authenticated;

create or replace function public.email_sender_stop(p_forget boolean default false) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare was text;
begin
  if auth.uid() is null or public.is_admin() is not true then raise exception using errcode = '42501', message = 'Super administrator access required'; end if;
  update public.email_sender set active = false, updated_at = now(), updated_by = auth.uid() where id returning from_email into was;
  if was is null then raise exception using errcode = 'P0002', message = 'No email sender is set up.'; end if;
  if p_forget then delete from public.email_sender where id; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), case when p_forget then 'email_sender_removed' else 'email_sender_stopped' end, was, '');
end $$;
revoke all on function public.email_sender_stop(boolean) from public, anon;
grant execute on function public.email_sender_stop(boolean) to authenticated;

-- The mailbox itself refused (wrong password, no connection): keep the messages, wait 15 minutes and tell the administrator.
create or replace function public.email_sender_result(p_error text) returns void language sql security definer set search_path = public, pg_temp as $$
  update public.email_sender set last_error = left(p_error, 300), last_error_at = case when p_error is null then null else now() end,
    paused_until = case when p_error is null then null else now() + interval '15 minutes' end where id and (p_error is not null or last_error is not null)
$$;
revoke all on function public.email_sender_result(text) from public, anon, authenticated;
grant execute on function public.email_sender_result(text) to service_role;

do $$ declare d text := pg_get_functiondef('public.system_alert_scan()'::regprocedure); a text := '-- Messages.'; begin
  if position(a in d) = 0 then raise exception 'system_alert_scan has changed; update migration 126'; end if;
  execute replace(d, a, $x$if exists (select 1 from public.email_sender where active and last_error is not null) then found := found || 'email_sender_failing'::text;
    execute put using 'email_sender_failing', 'urgent', 'Emails are not going out', 'The mailbox refused the portal. Open Settings, Communications & AI, and save the sender again.'; end if;
  $x$ || a);
end $$;

-- The worker's key is not part of a downloaded backup.
do $$ declare d text := pg_get_functiondef('public.backup_begin()'::regprocedure); a text := '''backup_exports'', ''access_codes'''; begin
  if position('communication_worker_key' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'backup_begin has changed; update migration 126'; end if;
  execute replace(d, a, a || ', ''communication_worker_key''');
end $$;

do $$ begin perform cron.schedule('communication-send', '* * * * *', 'select public.communication_kick()'); exception when others then raise notice 'pg_cron is not available'; end $$;
