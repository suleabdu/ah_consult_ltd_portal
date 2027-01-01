-- V20.45: a corrected staff name shows on every document that person signed. The signature picture, the position and the date stay as approved.
-- staff_signatures.signer_name keeps the name at the time of signing, for the record and for a signer whose account was removed.
create or replace function public.signature_json(p_id uuid, p_when timestamptz default null) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('name', coalesce(nullif(btrim(s.full_name), ''), g.signer_name), 'title', g.signer_title, 'image', g.image, 'signed_at', p_when)
  from public.staff_signatures g left join public.staff s on s.id = g.staff_id where g.id = p_id
$$;
-- A short mark of the names a document prints: when one changes, the next download is drawn again. Each row is [signature, date, staff, position].
create or replace function public.signature_names_mark(p_rows jsonb) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select left(md5(string_agg(coalesce(nullif(btrim(own.full_name), ''), g.signer_name, nullif(btrim(by_.full_name), ''), '-'), '|' order by x.n)), 8)
  from jsonb_array_elements(p_rows) with ordinality x(v, n)
  left join public.staff_signatures g on g.id = (x.v->>0)::uuid
  left join public.staff own on own.id = g.staff_id
  left join public.staff by_ on by_.id = (x.v->>2)::uuid
$$;
revoke all on function public.signature_json(uuid, timestamptz), public.signature_names_mark(jsonb) from public, anon, authenticated;
grant execute on function public.signature_json(uuid, timestamptz), public.signature_names_mark(jsonb) to service_role;
-- The same signature goes on after a change of name.
do $$
declare d text := replace(pg_get_functiondef('public.my_staff_details_save(jsonb)'::regprocedure), chr(13), ''); a int; z int; f text := '  insert into public.audit_log(actor, actor_name, action, target, note) values (s.id, s.full_name, ''staff_details_changed''';
begin
  a := position('  if ''full_name'' = any(ch) then' in d); z := position(f in d);
  if a = 0 then return; end if;
  if z < a then raise exception 'my_staff_details_save is not as expected'; end if;
  execute left(d, a - 1) || '  -- Signatures print the current name (signature_json), so every document signed follows the correction.' || chr(10) || substr(d, z);
end $$;
