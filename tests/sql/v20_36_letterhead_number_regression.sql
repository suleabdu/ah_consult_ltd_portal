-- V20.36: the company number has its own line; a number typed in front of the slogan is moved there once. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-000000203661', 'admin@v2036n.test');
update public.staff set role = 'administrator', status = 'approved' where id = '00000000-0000-4000-8000-000000203661';
insert into public.staff(id, email, full_name, role, status) select '00000000-0000-4000-8000-000000203661', 'admin@v2036n.test', 'Admin', 'administrator', 'approved' where not exists (select 1 from public.staff where id = '00000000-0000-4000-8000-000000203661');
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone) values
  ('00000000-0000-4000-8000-000000203671', 'Number and slogan', 'Sample Ltd', 'RC 1234567 · Training and Consultancy', 'Office 1', '0800'),
  ('00000000-0000-4000-8000-000000203672', 'Number only', 'Sample Ltd', 'RC: 7654321', 'Office 1', '0800'),
  ('00000000-0000-4000-8000-000000203673', 'Slogan only', 'Sample Ltd', 'Reaching 2000 learners a year', 'Office 1', '0800'),
  ('00000000-0000-4000-8000-000000203674', 'Looks similar', 'Sample Ltd', 'RC 2000s design training', 'Office 1', '0800');
\ir ../../supabase/migrations/127_letterhead_registration_number.sql
insert into r select 'a number in front of the slogan gets its own line', (select registration_no = 'RC 1234567' and organisation_tagline = 'Training and Consultancy' from public.institution_document_identity_profiles where label = 'Number and slogan');
insert into r select 'a number alone leaves no slogan behind', (select registration_no = 'RC: 7654321' and organisation_tagline = '' from public.institution_document_identity_profiles where label = 'Number only');
insert into r select 'other slogans are not touched', (select count(*) = 2 from public.institution_document_identity_profiles where label in ('Slogan only', 'Looks similar') and registration_no = '' and organisation_tagline <> '');
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true); perform set_config('request.jwt.claim.role', 'service_role', true); end $$;
select public.ahct_publish_document_identity('00000000-0000-4000-8000-000000203671', '00000000-0000-4000-8000-000000203661') > 0 as published \gset
insert into r select 'publishing a letterhead carries the number to every document', (select registration_no = 'RC 1234567' and organisation_tagline = 'Training and Consultancy' from public.institution_document_identity);
insert into r select 'result slips receive the number apart from the slogan', (select i->>'registration_no' = 'RC 1234567' and i->>'organisation_tagline' = 'Training and Consultancy' from public.portal_exam_slip_identity() i);
insert into r select 'deleting a design keeps the number', pg_get_functiondef('public.ahct_delete_document_identity(uuid,uuid)'::regprocedure) like '%p.registration_no,p.organisation_tagline%';
select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.36 letterhead number failures'; end if; end $$;
rollback;
