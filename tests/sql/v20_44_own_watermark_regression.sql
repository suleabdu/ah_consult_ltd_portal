-- V20.44: the logo as the watermark, or a picture of its own. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000044a01', 'v2044u1@example.test');
delete from public.staff where id = '00000000-0000-0000-0000-000000044a01';
insert into public.staff(id, email, full_name, role, status) values ('00000000-0000-0000-0000-000000044a01', 'v2044u1@example.test', 'Admin', 'administrator', 'approved');
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone, logo_path, watermark_path, watermark_mime) values ('00000000-0000-0000-0000-000000044d01', 'Own', 'Sample Ltd', 'Training', 'Office 1', '0800', 'logos/t44.png', 'watermarks/t44.png', 'image/png');
insert into r select 'nobody opens a picture before it is in use', not public.is_published_document_logo('watermarks/t44.png') and not public.is_published_document_logo(null) is true;
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true); perform public.ahct_publish_document_identity('00000000-0000-0000-0000-000000044d01', '00000000-0000-0000-0000-000000044a01'); end $$;
insert into r select 'the picture is used on every document and slip, beside the logo', watermark_path = 'watermarks/t44.png' and watermark_mime = 'image/png' and logo_path = 'logos/t44.png' and public.portal_exam_slip_identity() @> '{"watermark_path":"watermarks/t44.png","logo_path":"logos/t44.png"}' from public.institution_document_identity where id;
insert into r select 'and can be opened from a slip, like the logo', public.is_published_document_logo('watermarks/t44.png') and public.is_published_document_logo('logos/t44.png') and not public.is_published_document_logo('watermarks/other.png');
do $$ begin perform public.ahct_delete_document_identity('00000000-0000-0000-0000-000000044d01', '00000000-0000-0000-0000-000000044a01'); end $$;
insert into r select 'the AH default uses the logo again', watermark_path is null and not coalesce(public.is_published_document_logo('watermarks/t44.png'), false) from public.institution_document_identity where id;
do $$ begin perform public.ahct_restore_document_identity('00000000-0000-0000-0000-000000044d01', '00000000-0000-0000-0000-000000044a01'); end $$;
insert into r select 'and Undo brings the picture back', watermark_path = 'watermarks/t44.png' from public.institution_document_identity where id;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.44 watermark checks failed'; end if; end $$;
rollback;
