-- V20.26: intakes can be edited, archived and deleted when unused; test payments leave the totals and can be cleared (111). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000026' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.edit(n int, l text, o text, c text) returns text language sql as $$ select pg_temp.try(format('select public.admin_update_intake(%L,%L,%L,%L)', pg_temp.id('b', n), l, o, c)) $$;
create function pg_temp.arch(n int, a boolean) returns text language sql as $$ select pg_temp.try(format('select public.admin_archive_intake(%L,%L)', pg_temp.id('b', n), a)) $$;
create function pg_temp.del(n int, l text, why text default 'Made by mistake') returns text language sql as $$ select pg_temp.try(format('select public.admin_delete_intake(%L,%L,%L)', pg_temp.id('b', n), l, why)) $$;
create function pg_temp.mark(n int, t boolean, why text default 'Owner was testing') returns text language sql as $$ select pg_temp.try(format('select public.admin_mark_payments_test(array[%L]::uuid[],%L,%L)', pg_temp.id('d', n), t, why)) $$;
create function pg_temp.clr(n int, c text default 'clear') returns text language sql as $$ select pg_temp.try(format('select public.admin_clear_test_payments(array[%L]::uuid[],%L,%L)', pg_temp.id('d', n), c, 'Cleaning test data')) $$;
create function pg_temp.i(n int) returns public.intakes language sql security definer as $$ select * from public.intakes where id = pg_temp.id('b', n) $$;
create function pg_temp.p(n int) returns public.payments language sql security definer as $$ select * from public.payments where id = pg_temp.id('d', n) $$;
create function pg_temp.sum(k text) returns bigint language plpgsql as $$ begin return (public.payment_totals()->k->>'ngn')::bigint; end $$; -- plpgsql: each call sees the change made just before it

delete from public.payments;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2026.test' from generate_series(1, 6) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Admin','u1@v2026.test','administrator','approved'), (pg_temp.id('a',2),'Finance','u2@v2026.test','finance','approved'),
  (pg_temp.id('a',3),'Registrar','u3@v2026.test','registrar','approved'), (pg_temp.id('a',4),'Viewer','u4@v2026.test','viewer','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2026A','Revit','V2026',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',1),'V2026 used',2037,1,now() - interval '9 days',now() - interval '1 day',true), (pg_temp.id('b',2),'V2026 empty',2037,2,now(),now() + interval '9 days',true);
insert into public.applications(id, user_id, intake_id, status, total_ngn, pay_reference, pay_mode, admission_decision, payment_claimed_at, form_data) values
  (pg_temp.id('c',1), pg_temp.id('a',5), pg_temp.id('b',1), 'pending_payment', 5000, 'V2026-R1', 'live', 'pending', now(), '{"surname":"Bello","firstName":"Ada"}'),
  (pg_temp.id('c',2), pg_temp.id('a',6), pg_temp.id('b',1), 'pending_payment', 7000, 'V2026-R2', 'test', 'pending', now(), '{"surname":"Musa","firstName":"Ali"}');

-- Intakes
select pg_temp.be(4); set local role authenticated;
insert into r select 'a viewer changes nothing', pg_temp.edit(2, 'New name', '2037-02-01', '2037-03-01') like '42501%' and pg_temp.arch(2, true) like '42501%' and pg_temp.del(2, 'V2026 empty') like '42501%' and pg_temp.try('select * from public.admin_intake_use()') like '42501%';
reset role; select pg_temp.be(3); set local role authenticated;
insert into r select 'a used intake can be renamed; its student ID month stays', pg_temp.edit(1, '  V2026   renamed ', '2037-05-01', '2037-06-01') = 'ok' and (pg_temp.i(1)).label = 'V2026 renamed' and (pg_temp.i(1)).month = 1;
insert into r select 'the month of an unused intake follows its dates', pg_temp.edit(2, 'V2026 empty', '2037-08-01 08:00+01', '2037-09-01') = 'ok' and (pg_temp.i(2)).month = 8;
insert into r select 'a short name, a name in use, or dates in the wrong order are refused', pg_temp.edit(2, 'x', '2037-08-01', '2037-09-01') like '22023 Give%' and pg_temp.edit(2, 'v2026 RENAMED', '2037-08-01', '2037-09-01') like '22023 Another%' and pg_temp.edit(2, 'V2026 empty', '2037-09-01', '2037-08-01') like '22023 The closing%';
insert into r select 'the page is told what uses each intake', (select used->>'applications' = '2' from public.admin_intake_use() where id = pg_temp.id('b',1)) and (select used = '{}' from public.admin_intake_use() where id = pg_temp.id('b',2));
insert into r select 'undecided applications keep an intake out of the archive', pg_temp.arch(1, true) like '22023 Some applications%';
insert into r select 'archiving closes it; it cannot be changed or reopened until restored', pg_temp.arch(2, true) = 'ok' and (pg_temp.i(2)).archived_at is not null and not (pg_temp.i(2)).is_active and pg_temp.edit(2, 'Other', '2037-08-01', '2037-09-01') like '22023 Restore%'
  and pg_temp.try(format('update public.intakes set is_active = true where id = %L', pg_temp.id('b',2))) like '23514%';
insert into r select 'restoring brings it back closed', pg_temp.arch(2, false) = 'ok' and (pg_temp.i(2)).archived_at is null and not (pg_temp.i(2)).is_active;
insert into r select 'a registrar cannot delete, by the page or directly', pg_temp.del(2, 'V2026 empty') like '42501%';
do $$ begin delete from public.intakes where id = pg_temp.id('b',2); end $$;
insert into r select 'a direct delete removes nothing', (pg_temp.i(2)).id is not null;
reset role; select pg_temp.be(1); set local role authenticated;
insert into r select 'a used intake is not deleted, and the reason is named', pg_temp.del(1, 'V2026 renamed') like '22023 This intake has been used (2 applications%';
insert into r select 'the name and a reason are needed', pg_temp.del(2, 'wrong') like '22023 The name%' and pg_temp.del(2, 'V2026 empty', 'x') like '22023 Give a reason%';
insert into r select 'an empty intake is deleted', pg_temp.del(2, 'v2026 empty') = 'ok' and (pg_temp.i(2)).id is null;
reset role;
insert into r select 'every intake step is in the activity log', (select count(distinct action) from public.audit_log where actor in (pg_temp.id('a',1), pg_temp.id('a',3)) and action in ('intake_changed','intake_archived','intake_restored','intake_deleted')) = 4;

-- Payments
select pg_temp.be(2); set local role authenticated;
select public.admin_review_payment(pg_temp.id('c',1), 'approved', null), public.admin_review_payment(pg_temp.id('c',2), 'approved', null);
reset role;
update public.payments set id = pg_temp.id('d', right(reference, 1)::int) where reference like 'MANUAL-V2026%' and not exists (select 1 from public.student_documents d where d.metadata->>'payment_id' = payments.id::text);
create temp table m as select right(reference, 1)::int n, id from public.payments; grant select on m to authenticated;
create or replace function pg_temp.id(p text, n int) returns uuid language sql stable security definer as $$ select case when p = 'd' then (select x.id from pg_temp.m x where x.n = $2) else ('00000000-0000-0000-0000-000000026' || p || lpad(n::text, 2, '0'))::uuid end $$;
insert into public.payments(reference, expected_ngn, paid_ngn, source) values ('V2026-old', 3000, 3000, 'provider');
select pg_temp.be(2); set local role authenticated;
insert into r select 'a method in test mode makes a test payment', (pg_temp.p(2)).is_test and not (pg_temp.p(1)).is_test;
insert into r select 'only confirmed real money is counted', pg_temp.sum('real') = 5000 and pg_temp.sum('test') = 7000 and pg_temp.sum('unconfirmed') = 3000;
insert into r select 'Reports shows the same total', (public.management_analytics()->>'payment_value_ngn')::int = 5000 and (public.management_analytics()->>'payments_verified')::int = 1;
insert into r select 'finance marks a payment as test and back, with a reason', pg_temp.mark(1, true, 'x') like '22023 Give a reason%' and pg_temp.mark(1, true) = 'ok' and pg_temp.sum('real') = 0 and pg_temp.mark(1, false) = 'ok' and pg_temp.sum('real') = 5000 and (pg_temp.p(1)).test_note is null;
insert into r select 'the list names the payer and the kind', (select x->>'payer' = 'Ali Musa' and x->>'kind' = 'test' from jsonb_array_elements(public.payment_register()) x where x->>'reference' = 'MANUAL-V2026-R2') and jsonb_array_length(public.payment_register()) = 3;
insert into r select 'finance cannot clear', pg_temp.clr(2) like '42501%';
reset role; select pg_temp.be(3); set local role authenticated;
insert into r select 'a registrar cannot mark', pg_temp.mark(1, true) like '42501%';
reset role; select pg_temp.be(1); set local role authenticated;
insert into r select 'a real payment is never cleared', pg_temp.clr(1) like '22023 A real payment%' and (pg_temp.p(1)).id is not null;
insert into r select 'clearing needs the typed word', pg_temp.clr(2, 'yes') like '22023 Type CLEAR%';
insert into r select 'clearing waits for an unfinished form', pg_temp.clr(2) like '22023 An applicant is still%';
reset role; update public.applications set status = 'submitted' where id = pg_temp.id('c',2);
update public.student_documents set metadata = metadata || '{"pdf_path":"v2026/x.pdf","sha256":"00"}', status = 'available' where metadata->>'payment_id' = pg_temp.id('d',2)::text and document_key like 'payment_receipt:%';
insert into r select 'the test payment has a receipt', exists (select 1 from public.student_documents where metadata->>'payment_id' = pg_temp.id('d',2)::text);
select pg_temp.be(1); set local role authenticated;
insert into r select 'a test payment is cleared', pg_temp.clr(2) = 'ok' and pg_temp.sum('test') = 0 and pg_temp.sum('real') = 5000;
reset role;
insert into r select 'its receipts go, the PDF is queued for removal, the application stays', not exists (select 1 from public.student_documents where metadata->>'payment_id' = (select id::text from m where n = 2))
  and (select count(*) from public.file_cleanup_queue where bucket = 'issued-documents' and path = 'v2026/x.pdf') = 1 and (select paid_at is null and status = 'submitted' from public.applications where id = pg_temp.id('c',2));
insert into r select 'every payment step is in the activity log', (select count(distinct action) from public.audit_log where action in ('payment_marked_test','payment_marked_real','test_payment_cleared') and target like 'MANUAL-V2026%') = 3;
insert into r select 'the money rules are private', not has_table_privilege('anon', 'public.payments', 'select') or (select count(*) from pg_policies where tablename = 'payments' and cmd <> 'SELECT') = 0;
set local role anon; insert into r select 'visitors are refused', pg_temp.try('select public.payment_totals()') like '42501%' and pg_temp.try('select public.payment_register()') like '42501%' and pg_temp.arch(1, true) like '42501%'; reset role;

select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.26 checks failed'; end if; end $$;
rollback;
