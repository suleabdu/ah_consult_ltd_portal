-- V20.38: the size of the contact details on documents and result slips, in points. 7 is the standard; it was about 8.
alter table public.institution_document_identity add column if not exists contact_size smallint not null default 7;
alter table public.institution_document_identity_profiles add column if not exists contact_size smallint not null default 7;
do $$ begin
  alter table public.institution_document_identity add constraint institution_document_identity_contact_size_check check (contact_size between 6 and 10);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.institution_document_identity_profiles add constraint institution_document_identity_profiles_contact_size_check check (contact_size between 6 and 10);
exception when duplicate_object then null; end $$;
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch('public.ahct_publish_document_identity(uuid,uuid)', 'show_watermark=p.show_watermark,', 'show_watermark=p.show_watermark,contact_size=p.contact_size,');
select pg_temp.patch('public.portal_exam_slip_identity()', $a$'show_watermark', show_watermark,$a$, $b$'show_watermark', show_watermark, 'contact_size', contact_size,$b$);
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', 'accent_color,show_watermark,status,', 'accent_color,show_watermark,contact_size,status,');
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', $a$'brand_orange',true,'draft'$a$, $b$'brand_orange',true,p.contact_size,'draft'$b$);
