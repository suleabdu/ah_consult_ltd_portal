-- V20.44: the faint picture behind the text is the logo (watermark_path empty, as before) or a picture of its own.
alter table public.institution_document_identity add column if not exists watermark_path text, add column if not exists watermark_mime text;
alter table public.institution_document_identity_profiles add column if not exists watermark_path text, add column if not exists watermark_mime text;
create or replace function pg_temp.patch138(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch138('public.ahct_publish_document_identity(uuid,uuid)', 'logo_path=p.logo_path,logo_mime=p.logo_mime,', 'logo_path=p.logo_path,logo_mime=p.logo_mime,watermark_path=p.watermark_path,watermark_mime=p.watermark_mime,');
select pg_temp.patch138('public.portal_exam_slip_identity()', $a$'logo_path', logo_path,$a$, $b$'watermark_path', watermark_path, 'logo_path', logo_path,$b$);
-- Students may open the pictures of the design in use, and no others.
create or replace function public.is_published_document_logo(p_name text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.institution_document_identity where id = true and p_name in (logo_path, watermark_path))
$$;
