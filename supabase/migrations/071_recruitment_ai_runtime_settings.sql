-- Non-secret runtime controls for AI evidence review.  A database toggle alone
-- can never enable provider calls: the Edge Function also requires its server
-- environment flag, API credential and model allowlist.
create table if not exists public.recruitment_ai_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  model text check (model is null or model ~ '^[A-Za-z0-9._:-]{1,80}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.recruitment_ai_settings enable row level security;
revoke all on public.recruitment_ai_settings from public,anon,authenticated;
insert into public.recruitment_ai_settings(id,enabled,model) values(true,false,null)
 on conflict(id) do nothing;

-- Called only by the Edge Function with its service role. Missing data is off.
create or replace function public.recruitment_ai_runtime_settings()
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce((select jsonb_build_object('enabled',enabled,'model',model)
   from public.recruitment_ai_settings where id=true),
   jsonb_build_object('enabled',false,'model',null))
$$;
revoke all on function public.recruitment_ai_runtime_settings() from public,anon,authenticated;
grant execute on function public.recruitment_ai_runtime_settings() to service_role;

create or replace function public.admin_get_recruitment_ai_settings()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Super administrator access required'; end if;
 return public.recruitment_ai_runtime_settings();
end $$;
revoke all on function public.admin_get_recruitment_ai_settings() from public,anon;
grant execute on function public.admin_get_recruitment_ai_settings() to authenticated;

create or replace function public.admin_set_recruitment_ai_settings(p_enabled boolean,p_model text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare selected_model text:=nullif(trim(coalesce(p_model,'')), ''); who text;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Super administrator access required'; end if;
 if p_enabled is null or (selected_model is not null and selected_model !~ '^[A-Za-z0-9._:-]{1,80}$') then
   raise exception 'Enter a valid model identifier';
 end if;
 if p_enabled and selected_model is null then raise exception 'Choose a server-approved model before enabling AI review'; end if;
 insert into public.recruitment_ai_settings(id,enabled,model,updated_at,updated_by)
 values(true,p_enabled,selected_model,now(),auth.uid())
 on conflict(id) do update set enabled=excluded.enabled,model=excluded.model,
   updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),coalesce(who,'Administrator'),'recruitment_ai_settings_changed','recruitment_ai',
   'Enabled: '||p_enabled::text||'; model: '||coalesce(selected_model,'none'));
 return public.recruitment_ai_runtime_settings();
end $$;
revoke all on function public.admin_set_recruitment_ai_settings(boolean,text) from public,anon;
grant execute on function public.admin_set_recruitment_ai_settings(boolean,text) to authenticated;

-- Reset is an atomic disable and deletion of the configured model identifier.
create or replace function public.admin_reset_recruitment_ai_settings()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Super administrator access required'; end if;
 return public.admin_set_recruitment_ai_settings(false,null);
end $$;
revoke all on function public.admin_reset_recruitment_ai_settings() from public,anon;
grant execute on function public.admin_reset_recruitment_ai_settings() to authenticated;
