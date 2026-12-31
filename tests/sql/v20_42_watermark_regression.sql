-- V20.42: how large and how faint the logo behind the text is. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000042a01', 'v2042u1@example.test');
delete from public.staff where id = '00000000-0000-0000-0000-000000042a01';
insert into public.staff(id, email, full_name, role, status) values ('00000000-0000-0000-0000-000000042a01', 'v2042u1@example.test', 'Admin', 'administrator', 'approved');
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone) values ('00000000-0000-0000-0000-000000042d00', 'Plain', 'Sample Ltd', 'Training', 'Office 1', '0800');
insert into r select 'the standard size and faintness are used until something is chosen', watermark_size = 30 and watermark_opacity = 5 from public.institution_document_identity_profiles where id = '00000000-0000-0000-0000-000000042d00';
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone, watermark_size, watermark_opacity) values ('00000000-0000-0000-0000-000000042d01', 'Large', 'Sample Ltd', 'Training', 'Office 1', '0800', 75, 12);
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true); perform public.ahct_publish_document_identity('00000000-0000-0000-0000-000000042d01', '00000000-0000-0000-0000-000000042a01'); end $$;
insert into r select 'the choices are used on every document and slip', watermark_size = 75 and watermark_opacity = 12 and public.portal_exam_slip_identity() @> '{"watermark_size":75,"watermark_opacity":12}' from public.institution_document_identity where id;
insert into r select 'sizes and strengths outside the limits are refused', bool_and(pg_temp.try('update public.institution_document_identity set ' || x) like '23514%') from unnest(array['watermark_size = 9', 'watermark_size = 101', 'watermark_opacity = 0', 'watermark_opacity = 26']) x;
do $$ begin perform public.ahct_delete_document_identity('00000000-0000-0000-0000-000000042d01', '00000000-0000-0000-0000-000000042a01'); end $$;
insert into r select 'the AH default has the standard size and faintness', watermark_size = 30 and watermark_opacity = 5 from public.institution_document_identity where id;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.42 watermark checks failed'; end if; end $$;
rollback;
