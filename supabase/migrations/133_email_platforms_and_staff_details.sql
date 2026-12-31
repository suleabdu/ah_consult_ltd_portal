-- V20.40: any email platform can be added in Settings, and every member of staff keeps their own details up to date.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. email platforms ----------
alter table public.email_sender add column if not exists platform text check (length(platform) <= 60);
-- 465 and 2465 are encrypted from the start; 2525 and 2587 must switch to encryption before the sign-in. The hosting blocks 25 and 587.
alter table public.email_sender add column if not exists port int not null default 465 check (port in (465, 2465, 2525, 2587));
select pg_temp.patch('public.email_sender_get()', $a$'provider', provider, 'host', host,$a$, $b$'provider', provider, 'platform', platform, 'port', port, 'host', host,$b$);

-- ---------- 2. staff details ----------
alter table public.staff add column if not exists address text check (length(address) <= 250);

create or replace function public.my_staff_details() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.staff%rowtype;
begin
  select * into s from public.staff where id = auth.uid() and status = 'approved';
  if not found then raise exception using errcode = '42501', message = 'A staff account is required.'; end if;
  return jsonb_build_object('full_name', s.full_name, 'email', s.email, 'phone', s.phone, 'whatsapp', s.whatsapp_e164, 'address', s.address,
    'role', coalesce((select name from public.staff_roles where code = s.role), initcap(replace(s.role, '_', ' '))),
    'signed', exists (select 1 from public.staff_signatures where staff_id = s.id and retired_at is null));
end $$;

-- Only the person's own name and contact details. The role, the status and the sign-in email cannot be sent here.
create or replace function public.my_staff_details_save(p_details jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.staff%rowtype; g public.staff_signatures%rowtype; k text; v text; was text; ch text[] := '{}';
begin
  select * into s from public.staff where id = auth.uid() and status = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'A staff account is required.'; end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then raise exception using errcode = '22023', message = 'The details were not received. Please try again.'; end if;
  if not public.check_rate_limit('staffdetails:' || auth.uid(), 20, 86400) then raise exception using errcode = '54000', message = 'You have changed your details many times today. Try again tomorrow.'; end if;
  was := s.full_name;
  foreach k in array array['full_name', 'phone', 'whatsapp', 'address'] loop
    if not p_details ? k then continue; end if;
    v := btrim(regexp_replace(coalesce(p_details->>k, ''), '\s+', ' ', 'g'));
    if k = 'full_name' then
      if v = s.full_name then continue; end if;
      if length(v) not between 3 and 120 or v !~ '[[:alpha:]].*[[:alpha:]]' or v ~ '[<>0-9@{}\\/|"]' then raise exception using errcode = '22023', message = 'Enter your full name in letters.'; end if;
      s.full_name := v;
    elsif k = 'address' then
      if v = coalesce(s.address, '') then continue; end if;
      if length(v) > 250 then raise exception using errcode = '22023', message = 'Keep the address within 250 characters.'; end if;
      s.address := nullif(v, '');
    else
      if v = coalesce(case k when 'phone' then s.phone else s.whatsapp_e164 end, '') then continue; end if;
      if v = '' then if k = 'phone' then raise exception using errcode = '22023', message = 'Enter your phone number.'; end if;
      else
        v := coalesce(public.ahct_normalize_whatsapp_phone(v), regexp_replace(v, '[\s().-]', '', 'g'));
        if v !~ '^\+[1-9][0-9]{7,14}$' or v ~ '^\+234' and public.ahct_normalize_whatsapp_phone(v) is null then raise exception using errcode = '22023', message = case k when 'phone' then 'Enter a valid phone number.' else 'Enter a valid WhatsApp number.' end; end if;
      end if;
      if k = 'phone' then s.phone := v;
      else -- An agreement to receive messages belongs to the number it was given for.
        s.whatsapp_e164 := nullif(v, ''); s.whatsapp_opt_in_at := null; s.whatsapp_opt_in_source := null;
      end if;
    end if;
    ch := ch || k;
  end loop;
  if cardinality(ch) = 0 then return public.my_staff_details(); end if;
  update public.staff set full_name = s.full_name, phone = s.phone, address = s.address, whatsapp_e164 = s.whatsapp_e164, whatsapp_opt_in_at = s.whatsapp_opt_in_at, whatsapp_opt_in_source = s.whatsapp_opt_in_source where id = s.id;
  update public.lecturers set full_name = s.full_name, phone = s.phone where user_id = s.id; -- what students see beside a course
  if 'full_name' = any(ch) then
    -- Documents already signed keep the name they were signed with; the next ones carry the new name over the same signature.
    update public.staff_signatures set retired_at = now() where staff_id = s.id and retired_at is null returning * into g;
    if found then insert into public.staff_signatures(staff_id, signer_name, signer_title, image, method) values (s.id, s.full_name, g.signer_title, g.image, g.method); end if;
  end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (s.id, s.full_name, 'staff_details_changed', s.id::text,
    case when 'full_name' = any(ch) then 'Name: ' || was || ' to ' || s.full_name || '. ' else '' end || 'Changed: ' || array_to_string(ch, ', '));
  return public.my_staff_details();
end $$;
revoke all on function public.my_staff_details(), public.my_staff_details_save(jsonb) from public, anon;
grant execute on function public.my_staff_details(), public.my_staff_details_save(jsonb) to authenticated;
