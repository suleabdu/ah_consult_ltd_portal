-- V20.45: a corrected staff name shows on everything that person signed. All changes are rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean) on commit drop;
create temp table k(n int primary key, mark text) on commit drop;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-000020450' || p || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2045.test' from generate_series(1, 3) n;
delete from public.staff where id in (select pg_temp.id('a', n) from generate_series(1, 3) n);
insert into public.staff(id, email, full_name, role, status) values (pg_temp.id('a', 1), 'u1@v2045.test', 'Wrong Coordinator', 'academic', 'approved'), (pg_temp.id('a', 2), 'u2@v2045.test', 'Rita Registrar', 'registrar', 'approved');
-- 1 is an earlier signature, 2 the current one, 3 the registrar's, 4 of an account that was removed.
insert into public.staff_signatures(id, staff_id, signer_name, signer_title, image, method, created_at, retired_at) select pg_temp.id('b', x.n), x.s, x.nm, x.t, 'data:image/png;base64,' || repeat('A', 240), 'drawn', now() - interval '1 day', x.z
  from (values (1, pg_temp.id('a', 1), 'Older Name', 'Academic Coordinator', now()), (2, pg_temp.id('a', 1), 'Wrong Coordinator', 'Academic Coordinator', null), (3, pg_temp.id('a', 2), 'Rita Registrar', 'Registrar', null), (4, null::uuid, 'Left Long Ago', 'Academic Coordinator', now())) x(n, s, nm, t, z);
create function pg_temp.mark(variadic n int[]) returns text language sql as $$ select public.signature_names_mark((select jsonb_agg(jsonb_build_array(pg_temp.id('b', i), now(), null, 'x')) from unnest(n) i)) $$;
insert into k values (1, pg_temp.mark(1, 3)), (2, pg_temp.mark(2)), (3, pg_temp.mark(3)), (4, pg_temp.mark(4)), (5, public.signature_names_mark(jsonb_build_array(jsonb_build_array(null, now(), pg_temp.id('a', 1), 'x'))));
select set_config('request.jwt.claim.sub', pg_temp.id('a', 1)::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id('a', 1), 'role', 'authenticated')::text, true);
select public.my_staff_details_save('{"full_name":"Corrected Coordinator"}');
insert into r select 'every signature of that person prints the corrected name', bool_and(public.signature_json(pg_temp.id('b', n))->>'name' = 'Corrected Coordinator') from generate_series(1, 2) n;
insert into r select 'the position, picture and date stay', public.signature_json(pg_temp.id('b', 1), '2026-12-20') @> jsonb_build_object('title', 'Academic Coordinator', 'image', 'data:image/png;base64,' || repeat('A', 240)) and (public.signature_json(pg_temp.id('b', 1), '2026-12-20')->>'signed_at')::timestamptz = '2026-12-20';
insert into r select 'other signers are untouched', public.signature_json(pg_temp.id('b', 3))->>'name' = 'Rita Registrar' and public.signature_json(pg_temp.id('b', 4))->>'name' = 'Left Long Ago';
insert into r select 'documents of that person are drawn again, others are not', (select mark from k where n = 1) <> pg_temp.mark(1, 3) and (select mark from k where n = 2) <> pg_temp.mark(2) and (select mark from k where n = 3) = pg_temp.mark(3) and (select mark from k where n = 4) = pg_temp.mark(4);
insert into r select 'also where only the name is printed', (select mark from k where n = 5) <> public.signature_names_mark(jsonb_build_array(jsonb_build_array(null, now(), pg_temp.id('a', 1), 'x')));
insert into r select 'no second signature is made, and the name at signing is on record', (select count(*) from public.staff_signatures where staff_id = pg_temp.id('a', 1)) = 2 and (select signer_name from public.staff_signatures where id = pg_temp.id('b', 2)) = 'Wrong Coordinator';
insert into r select 'the change is in the activity log', exists (select 1 from public.audit_log where actor = pg_temp.id('a', 1) and action = 'staff_details_changed' and note like 'Name: Wrong Coordinator to Corrected Coordinator.%');
insert into r select 'people cannot read signatures themselves', not bool_or(has_function_privilege(w, f, 'execute')) from unnest(array['anon', 'authenticated']) w, unnest(array['public.signature_json(uuid,timestamptz)', 'public.signature_names_mark(jsonb)']) f;
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
rollback;
