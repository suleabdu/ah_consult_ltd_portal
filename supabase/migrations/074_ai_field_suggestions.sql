-- AI field suggestions ("Suggest" buttons on forms across the portal).
-- The super administrator chooses the provider, model and limits in
-- Admin Dashboard > Communications & AI settings. The provider API key is kept
-- in Supabase Vault and is only ever read by the ai-suggest Edge Function with
-- the service role; browsers can see whether a key is set, never the key.
create table if not exists public.ai_assist_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  provider text check (provider is null or provider in ('openai','anthropic','gemini','openai_compatible')),
  model text check (model is null or model ~ '^[A-Za-z0-9._:/-]{1,120}$'),
  base_url text check (base_url is null or base_url ~ '^https://[^\s]{4,300}$'),
  key_secret_id uuid,
  allow_public boolean not null default false,
  daily_limit integer not null default 1000 check (daily_limit between 1 and 100000),
  user_hourly_limit integer not null default 60 check (user_hourly_limit between 1 and 1000),
  guidance text check (guidance is null or length(guidance) <= 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.ai_assist_settings enable row level security;
revoke all on public.ai_assist_settings from public, anon, authenticated;
insert into public.ai_assist_settings(id) values (true) on conflict (id) do nothing;

create table if not exists public.ai_assist_usage (
  day date not null default current_date,
  requests integer not null default 0,
  signed_out integer not null default 0,
  primary key (day)
);
alter table public.ai_assist_usage enable row level security;
revoke all on public.ai_assist_usage from public, anon, authenticated;

-- Is the Suggest button available? Safe for anyone: no configuration details.
create or replace function public.ai_suggest_status()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select jsonb_build_object(
      'enabled', s.enabled and s.provider is not null and s.model is not null and s.key_secret_id is not null,
      'public', s.allow_public)
    from public.ai_assist_settings s where s.id), jsonb_build_object('enabled', false, 'public', false))
$$;
revoke all on function public.ai_suggest_status() from public;
grant execute on function public.ai_suggest_status() to anon, authenticated, service_role;

create or replace function public.admin_get_ai_assist_settings()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.ai_assist_settings%rowtype; today integer; week integer;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Super administrator access required'; end if;
  select * into s from public.ai_assist_settings where id;
  select coalesce(sum(requests) filter (where day = current_date), 0), coalesce(sum(requests), 0)
    into today, week from public.ai_assist_usage where day > current_date - 7;
  return jsonb_build_object(
    'enabled', coalesce(s.enabled, false), 'provider', s.provider, 'model', s.model, 'base_url', s.base_url,
    'key_set', s.key_secret_id is not null, 'allow_public', coalesce(s.allow_public, false),
    'daily_limit', coalesce(s.daily_limit, 1000), 'user_hourly_limit', coalesce(s.user_hourly_limit, 60),
    'guidance', s.guidance, 'updated_at', s.updated_at, 'requests_today', today, 'requests_week', week);
end $$;
revoke all on function public.admin_get_ai_assist_settings() from public, anon;
grant execute on function public.admin_get_ai_assist_settings() to authenticated;

-- p_settings: enabled, provider, model, base_url, api_key (blank = keep),
-- clear_key, allow_public, daily_limit, user_hourly_limit, guidance.
create or replace function public.admin_save_ai_assist_settings(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.ai_assist_settings%rowtype;
  v_provider text := nullif(trim(coalesce(p_settings->>'provider','')), '');
  v_model text := nullif(trim(coalesce(p_settings->>'model','')), '');
  v_base text := nullif(trim(coalesce(p_settings->>'base_url','')), '');
  v_key text := nullif(trim(coalesce(p_settings->>'api_key','')), '');
  v_enabled boolean := coalesce((p_settings->>'enabled')::boolean, false);
  v_secret uuid; who text;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Super administrator access required'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'Settings are required'; end if;
  if v_provider is not null and v_provider not in ('openai','anthropic','gemini','openai_compatible') then raise exception 'Choose a supported AI provider'; end if;
  if v_model is not null and v_model !~ '^[A-Za-z0-9._:/-]{1,120}$' then raise exception 'Enter a valid model name'; end if;
  if v_provider = 'openai_compatible' and (v_base is null or v_base !~ '^https://[^\s]{4,300}$') then raise exception 'Enter the https:// base URL of the OpenAI-compatible service'; end if;
  if v_provider is distinct from 'openai_compatible' then v_base := null; end if;
  if v_key is not null and length(v_key) not between 8 and 400 then raise exception 'The API key does not look valid'; end if;

  select * into s from public.ai_assist_settings where id for update;
  v_secret := s.key_secret_id;
  if coalesce((p_settings->>'clear_key')::boolean, false) and v_secret is not null then
    delete from vault.secrets where id = v_secret; v_secret := null;
  end if;
  if v_key is not null then
    if v_secret is not null and exists (select 1 from vault.secrets where id = v_secret) then
      perform vault.update_secret(v_secret, v_key);
    else
      v_secret := vault.create_secret(v_key, 'ahct-ai-assist-' || gen_random_uuid()::text, 'AH Consult AI field suggestions provider key');
    end if;
  end if;
  if v_enabled and (v_provider is null or v_model is null or v_secret is null) then
    raise exception 'Choose a provider and model and save an API key before turning AI suggestions on';
  end if;

  update public.ai_assist_settings set
    enabled = v_enabled, provider = v_provider, model = v_model, base_url = v_base, key_secret_id = v_secret,
    allow_public = coalesce((p_settings->>'allow_public')::boolean, false),
    daily_limit = least(100000, greatest(1, coalesce((p_settings->>'daily_limit')::int, 1000))),
    user_hourly_limit = least(1000, greatest(1, coalesce((p_settings->>'user_hourly_limit')::int, 60))),
    guidance = nullif(left(trim(coalesce(p_settings->>'guidance','')), 2000), ''),
    updated_at = now(), updated_by = auth.uid()
  where id;

  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Administrator'), 'ai_assist_settings_changed', 'ai_assist',
    'Enabled: ' || v_enabled::text || '; provider: ' || coalesce(v_provider, 'none') || '; model: ' || coalesce(v_model, 'none') ||
    case when v_key is not null then '; API key replaced' else '' end);
  return public.admin_get_ai_assist_settings();
end $$;
revoke all on function public.admin_save_ai_assist_settings(jsonb) from public, anon;
grant execute on function public.admin_save_ai_assist_settings(jsonb) to authenticated;

-- Service role only: the configuration including the decrypted key.
create or replace function public.ai_assist_runtime()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'provider', s.provider, 'model', s.model, 'base_url', s.base_url,
    'allow_public', s.allow_public, 'daily_limit', s.daily_limit, 'user_hourly_limit', s.user_hourly_limit,
    'guidance', s.guidance,
    'api_key', (select d.decrypted_secret from vault.decrypted_secrets d where d.id = s.key_secret_id))
  from public.ai_assist_settings s where s.id
$$;
revoke all on function public.ai_assist_runtime() from public, anon, authenticated;
grant execute on function public.ai_assist_runtime() to service_role;

-- Service role only: count a request; returns false once the daily limit is reached.
create or replace function public.ai_assist_count(p_signed_out boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare lim integer; used integer;
begin
  select daily_limit into lim from public.ai_assist_settings where id;
  insert into public.ai_assist_usage(day, requests, signed_out) values (current_date, 1, case when p_signed_out then 1 else 0 end)
  on conflict (day) do update set requests = public.ai_assist_usage.requests + 1,
    signed_out = public.ai_assist_usage.signed_out + case when p_signed_out then 1 else 0 end
  returning requests into used;
  return used <= coalesce(lim, 1000);
end $$;
revoke all on function public.ai_assist_count(boolean) from public, anon, authenticated;
grant execute on function public.ai_assist_count(boolean) to service_role;
