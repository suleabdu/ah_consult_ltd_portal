-- Personal appearance preferences for every signed-in profile (students, tutors,
-- staff, HR and administrators). Preferences are cosmetic only: they never
-- change permissions, and the browser keeps working from its local copy when
-- this table is unavailable.
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  appearance jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_preferences enable row level security;
revoke all on public.user_preferences from public, anon, authenticated;

-- Only a fixed vocabulary is stored, so a saved preference can never inject
-- markup, CSS or URLs into another page.
create or replace function public.clean_appearance(p jsonb)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'theme',    case when p->>'theme'    in ('system','light','dark')                      then p->>'theme' end,
    'text',     case when p->>'text'     in ('sm','md','lg','xl')                          then p->>'text' end,
    'contrast', case when p->>'contrast' in ('normal','high')                              then p->>'contrast' end,
    'motion',   case when p->>'motion'   in ('full','reduced')                             then p->>'motion' end,
    'density',  case when p->>'density'  in ('comfortable','compact')                      then p->>'density' end,
    'accent',   case when p->>'accent'   in ('brand','blue','green','purple','teal','rose') then p->>'accent' end,
    'font',     case when p->>'font'     in ('default','readable','lexend')           then p->>'font' end
  ))
$$;
revoke all on function public.clean_appearance(jsonb) from public, anon;
grant execute on function public.clean_appearance(jsonb) to authenticated, service_role;

create or replace function public.my_appearance()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select appearance from public.user_preferences where user_id = auth.uid()), '{}'::jsonb)
$$;
revoke all on function public.my_appearance() from public, anon;
grant execute on function public.my_appearance() to authenticated;

create or replace function public.save_my_appearance(p_appearance jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare cleaned jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  if p_appearance is null or jsonb_typeof(p_appearance) <> 'object' or length(p_appearance::text) > 2000 then
    raise exception 'Invalid appearance settings.';
  end if;
  cleaned := public.clean_appearance(p_appearance);
  insert into public.user_preferences(user_id, appearance, updated_at)
  values (auth.uid(), cleaned, now())
  on conflict (user_id) do update set appearance = excluded.appearance, updated_at = excluded.updated_at;
  return cleaned;
end $$;
revoke all on function public.save_my_appearance(jsonb) from public, anon;
grant execute on function public.save_my_appearance(jsonb) to authenticated;
