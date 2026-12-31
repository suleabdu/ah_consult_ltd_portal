-- V20.43: the company number has its own place on the letterhead, and Settings > Documents reads the design straight from the database.
do $$ declare t text; begin
  foreach t in array array['institution_document_identity','institution_document_identity_profiles'] loop
    -- auto = under the name, as before
    execute format('alter table public.%I add column if not exists registration_align text not null default ''auto''', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_registration_align_check');
    execute format('alter table public.%I add constraint %I check (registration_align in (''auto'',''top_left'',''top_center'',''top_right''))', t, t || '_registration_align_check');
  end loop;
end $$;
create or replace function pg_temp.patch137(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch137('public.ahct_publish_document_identity(uuid,uuid)', 'contact_align=p.contact_align,', 'contact_align=p.contact_align,registration_align=p.registration_align,');
select pg_temp.patch137('public.portal_exam_slip_identity()', $a$'contact_align', contact_align,$a$, $b$'contact_align', contact_align, 'registration_align', registration_align,$b$);
select pg_temp.patch137('public.ahct_delete_document_identity(uuid,uuid)', 'phone,email,website,contact_align,', 'phone,email,website,registration_align,contact_align,');
select pg_temp.patch137('public.ahct_delete_document_identity(uuid,uuid)', 'p.phone,p.email,p.website,p.contact_align,', 'p.phone,p.email,p.website,p.registration_align,p.contact_align,');

-- The design in use and the saved ones, for an approved administrator only.
create or replace function public.document_design_settings() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.staff where id = auth.uid() and role = 'administrator' and status = 'approved') then raise exception using errcode = '42501', message = 'An approved administrator account is required.'; end if;
  return jsonb_build_object(
    'identity', (select to_jsonb(i) - 'updated_by' || jsonb_build_object('has_logo', i.logo_path is not null) from public.institution_document_identity i where i.id),
    'profiles', coalesce((select jsonb_agg(to_jsonb(p) - 'updated_by' - 'logo_path' || jsonb_build_object('has_logo', p.logo_path is not null) order by p.is_default desc, p.updated_at desc)
      from (select * from public.institution_document_identity_profiles where deleted_at is null order by is_default desc, updated_at desc limit 100) p), '[]'));
end $$;
revoke all on function public.document_design_settings() from public, anon;
grant execute on function public.document_design_settings() to authenticated;
