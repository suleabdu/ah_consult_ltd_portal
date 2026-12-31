-- V20.42: an administrator chooses how large and how faint the logo behind the text is.
-- watermark_size = its width as a percentage of the page; watermark_opacity = how strongly it is printed, in per cent.
do $$ declare t text; begin
  foreach t in array array['institution_document_identity','institution_document_identity_profiles'] loop
    execute format('alter table public.%I add column if not exists watermark_size smallint not null default 30, add column if not exists watermark_opacity smallint not null default 5', t);
    execute format('alter table public.%I drop constraint if exists %I, drop constraint if exists %I', t, t || '_watermark_size_check', t || '_watermark_opacity_check');
    execute format('alter table public.%I add constraint %I check (watermark_size between 10 and 100), add constraint %I check (watermark_opacity between 1 and 25)', t, t || '_watermark_size_check', t || '_watermark_opacity_check');
  end loop;
end $$;
create or replace function pg_temp.patch136(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch136('public.ahct_publish_document_identity(uuid,uuid)', 'show_watermark=p.show_watermark,', 'show_watermark=p.show_watermark,watermark_size=p.watermark_size,watermark_opacity=p.watermark_opacity,');
select pg_temp.patch136('public.portal_exam_slip_identity()', $a$'show_watermark', show_watermark,$a$, $b$'show_watermark', show_watermark, 'watermark_size', watermark_size, 'watermark_opacity', watermark_opacity,$b$);
-- Deleting the design in use goes back to the AH default, which has the standard size and faintness.
