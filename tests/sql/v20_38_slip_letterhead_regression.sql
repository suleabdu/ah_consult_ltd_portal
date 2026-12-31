-- V20.38: result slips follow the saved letterhead position; deleting the design in use keeps it. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-000000203861', 'admin@v2038.test');
update public.staff set role = 'administrator', status = 'approved' where id = '00000000-0000-4000-8000-000000203861';
insert into public.staff(id, email, full_name, role, status) select '00000000-0000-4000-8000-000000203861', 'admin@v2038.test', 'Admin', 'administrator', 'approved' where not exists (select 1 from public.staff where id = '00000000-0000-4000-8000-000000203861');
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone, header_alignment, stationery_style, accent_color, show_watermark, contact_size) values
  ('00000000-0000-4000-8000-000000203871', 'Centred', 'Sample Ltd', 'Training', 'Office 1', '0800', 'center', 'classic_frame', 'navy', false, 9),
  ('00000000-0000-4000-8000-000000203872', 'Left', 'Sample Ltd', 'Training', 'Office 2', '0800', 'left', 'native', 'navy', true, 6);
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true); perform set_config('request.jwt.claim.role', 'service_role', true); end $$;
do $$ begin perform public.ahct_publish_document_identity('00000000-0000-4000-8000-000000203871', '00000000-0000-4000-8000-000000203861'); end $$;
insert into r select 'slips know the size of the contact details', (public.portal_exam_slip_identity()->>'contact_size')::int = 9;
insert into r select 'slips know the letterhead position', public.portal_exam_slip_identity()->>'header_alignment' = 'center' and public.portal_exam_slip_identity()->>'stationery_style' = 'classic_frame';
do $$ begin perform public.ahct_delete_document_identity('00000000-0000-4000-8000-000000203871', '00000000-0000-4000-8000-000000203861'); end $$;
insert into r select 'deleting a centred design goes to the AH default and stays centred', header_alignment = 'center' and stationery_style = 'ah_consult_diagonal' and accent_color = 'brand_orange' and show_watermark and postal_address = 'Office 1' from public.institution_document_identity where id = true;
do $$ begin perform public.ahct_publish_document_identity('00000000-0000-4000-8000-000000203872', '00000000-0000-4000-8000-000000203861'); perform public.ahct_delete_document_identity('00000000-0000-4000-8000-000000203872', '00000000-0000-4000-8000-000000203861'); end $$;
insert into r select 'a letterhead on the left stays on the left', header_alignment = 'left' and stationery_style = 'ah_consult_diagonal' and postal_address = 'Office 2' from public.institution_document_identity where id = true;
insert into r select 'and keeps the size of the contact details', contact_size = 6 from public.institution_document_identity where id = true;
\ir ../../supabase/migrations/129_slip_letterhead_position.sql
\ir ../../supabase/migrations/130_document_contact_size.sql
insert into r select 'the change can be applied twice', public.portal_exam_slip_identity() ? 'header_alignment';
insert into r select 'the identity stays closed to the browser', not has_function_privilege('anon', 'public.portal_exam_slip_identity()', 'execute') and not has_function_privilege('authenticated', 'public.portal_exam_slip_identity()', 'execute');
do $$ begin begin update public.institution_document_identity set contact_size = 40 where id = true; insert into r values ('only sensible sizes are kept', false); exception when check_violation then insert into r values ('only sensible sizes are kept', true); end; end $$;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'v20.38 slip checks failed'; end if; end $$;
rollback;
