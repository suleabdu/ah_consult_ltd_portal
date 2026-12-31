-- V20.43: the place of the company number, and who may read the design. Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000043a01', 'v2043u1@example.test');
delete from public.staff where id = '00000000-0000-0000-0000-000000043a01';
insert into public.staff(id, email, full_name, role, status) values ('00000000-0000-0000-0000-000000043a01', 'v2043u1@example.test', 'Admin', 'administrator', 'approved');
insert into auth.users(id, email) values ('00000000-0000-0000-0000-000000043a02', 'v2043u2@example.test'); delete from public.staff where id = '00000000-0000-0000-0000-000000043a02';
insert into public.staff(id, email, full_name, role, status) values ('00000000-0000-0000-0000-000000043a02', 'v2043u2@example.test', 'Registrar', 'registrar', 'approved');
insert into public.institution_document_identity_profiles(id, label, organisation_name, organisation_tagline, postal_address, phone, registration_no, registration_align) values ('00000000-0000-0000-0000-000000043d01', 'Top', 'Sample Ltd', 'Training', 'Office 1', '0800', 'RC 1', 'top_right');
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true); perform public.ahct_publish_document_identity('00000000-0000-0000-0000-000000043d01', '00000000-0000-0000-0000-000000043a01'); end $$;
insert into r select 'the place is used on every document and slip', registration_align = 'top_right' and public.portal_exam_slip_identity() @> '{"registration_align":"top_right"}' from public.institution_document_identity where id;
insert into r select 'only known places are kept', pg_temp.try($q$update public.institution_document_identity set registration_align = 'bottom'$q$) like '23514%';
create function pg_temp.be(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claim.role', 'authenticated', true); select null::void $$;
do $$ begin perform pg_temp.be('00000000-0000-0000-0000-000000043a01'); end $$;
insert into r select 'an administrator reads the design in use and the saved ones', d->'identity'->>'registration_align' = 'top_right' and d->'profiles'->0->>'id' = '00000000-0000-0000-0000-000000043d01' and (d->'profiles'->0->>'is_default')::boolean and not (d->'identity' ? 'updated_by') from (select public.document_design_settings() d) x;
do $$ begin perform pg_temp.be('00000000-0000-0000-0000-000000043a02'); end $$;
insert into r select 'other staff do not', pg_temp.try('select public.document_design_settings()') like '42501%';
insert into r select 'and visitors cannot ask', not has_function_privilege('anon', 'public.document_design_settings()', 'execute');
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('request.jwt.claim.role', 'service_role', true); perform public.ahct_delete_document_identity('00000000-0000-0000-0000-000000043d01', '00000000-0000-0000-0000-000000043a01'); end $$;
insert into r select 'the place stays when the design goes back to the AH default', registration_align = 'top_right' from public.institution_document_identity where id;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.43 company number checks failed'; end if; end $$;
rollback;
