-- V20.48: one design for every email of the portal (Settings, Communications & AI, Email design).
create table if not exists public.email_design (
  id boolean primary key default true check (id), design jsonb not null, previous jsonb,
  updated_at timestamptz not null default now(), updated_by uuid
);
alter table public.email_design enable row level security;
revoke all on public.email_design from public, anon, authenticated;
grant select on public.email_design to service_role;

create or replace function public.email_design_default() returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('style', 'plain', 'align', 'left', 'color', '#945f08', 'show_logo', true, 'logo_path', null, 'name', 'AH Student Hub', 'tagline', '',
    'greeting', 'Hello {name},', 'closing', '', 'note', '', 'show', jsonb_build_array('address', 'phone', 'email', 'website'))
$$;

-- Keeps only the known parts of a design, and refuses what does not fit.
create or replace function public.email_design_clean(p jsonb) returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare d jsonb := public.email_design_default(); k text; v text; lim int;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception using errcode = '22023', message = 'The design could not be read.'; end if;
  if coalesce(p->>'style', '') not in ('plain', 'band') or coalesce(p->>'align', '') not in ('left', 'center') then raise exception using errcode = '22023', message = 'Choose one of the listed headers.'; end if;
  if coalesce(p->>'color', '') !~ '^#[0-9a-f]{6}$' then raise exception using errcode = '22023', message = 'Choose a colour.'; end if;
  if jsonb_typeof(p->'show_logo') is distinct from 'boolean' then raise exception using errcode = '22023', message = 'The design could not be read.'; end if;
  if p->>'logo_path' is not null and p->>'logo_path' !~ '^email/[a-z0-9-]{8,60}\.(png|jpg)$' then raise exception using errcode = '22023', message = 'Upload the logo again.'; end if;
  d := d || jsonb_build_object('style', p->>'style', 'align', p->>'align', 'color', p->>'color', 'show_logo', p->'show_logo', 'logo_path', p->>'logo_path');
  foreach k in array array['name', 'tagline', 'greeting', 'closing', 'note'] loop
    v := btrim(regexp_replace(replace(coalesce(p->>k, ''), E'\r', ''), '[ \t]+', ' ', 'g')); lim := case k when 'name' then 60 when 'tagline' then 100 when 'greeting' then 80 else 300 end;
    if k not in ('closing', 'note') then v := regexp_replace(v, '\n+', ' ', 'g'); end if;
    if char_length(v) > lim then raise exception using errcode = '22023', message = 'One of the texts is too long.'; end if;
    d := d || jsonb_build_object(k, v);
  end loop;
  if not (p->>'show_logo')::boolean and d->>'name' = '' then raise exception using errcode = '22023', message = 'Show the logo or type a name, so that people know who is writing.'; end if;
  return d || jsonb_build_object('show', coalesce((select jsonb_agg(x order by o) from unnest(array['address', 'phone', 'email', 'website']) with ordinality u(x, o) where jsonb_typeof(p->'show') = 'array' and p->'show' ? x), '[]'::jsonb));
end $$;

-- What an email needs: the design, and the contact details of the letterhead.
create or replace function public.email_design_now() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('design', public.email_design_default() || coalesce((select design from public.email_design where id), '{}'::jsonb),
    'contact', coalesce((select jsonb_build_object('address', postal_address, 'phone', phone, 'email', email, 'website', website) from public.institution_document_identity where id), '{}'::jsonb))
$$;

create or replace function public.email_design_guard() returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.staff where id = auth.uid() and role = 'administrator' and status = 'approved') then raise exception using errcode = '42501', message = 'An approved administrator account is required.'; end if;
end $$;

create or replace function public.email_design_get() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.email_design_guard();
  return public.email_design_now() || jsonb_build_object('undo', exists (select 1 from public.email_design where id and previous is not null), 'default', public.email_design_default(),
    'sender', exists (select 1 from public.email_sender where id and access_token_enc is not null), 'me', (select email from public.staff where id = auth.uid()));
end $$;

create or replace function public.email_design_save(p_design jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare n jsonb; was jsonb;
begin
  perform public.email_design_guard(); n := public.email_design_clean(p_design); was := public.email_design_now()->'design';
  if was is distinct from n then
    insert into public.email_design(id, design, previous, updated_by) values (true, n, was, auth.uid())
      on conflict (id) do update set design = excluded.design, previous = excluded.previous, updated_at = now(), updated_by = excluded.updated_by;
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'email_design_changed', 'settings', 'The design of every email was changed');
  end if;
  return public.email_design_get();
end $$;

create or replace function public.email_design_undo() returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.email_design_guard();
  update public.email_design set design = previous, previous = design, updated_at = now(), updated_by = auth.uid() where id and previous is not null;
  if not found then raise exception using errcode = 'P0002', message = 'There is no earlier design.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'email_design_changed', 'settings', 'The earlier design of the emails was put back');
  return public.email_design_get();
end $$;

revoke all on function public.email_design_default(), public.email_design_clean(jsonb), public.email_design_now(), public.email_design_guard(), public.email_design_get(), public.email_design_save(jsonb), public.email_design_undo() from public, anon, authenticated;
grant execute on function public.email_design_get(), public.email_design_save(jsonb), public.email_design_undo() to authenticated;
grant execute on function public.email_design_now() to service_role;
