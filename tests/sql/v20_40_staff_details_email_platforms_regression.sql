-- V20.40: staff change their own details, and any email platform can be saved (133). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-00000004000' || n u) x $$;
create function pg_temp.save(j jsonb) returns text language sql as $$ select pg_temp.try(format('select public.my_staff_details_save(%L)', j)) $$;
insert into auth.users(id, email) select ('00000000-0000-0000-0000-00000004000' || n)::uuid, 'u' || n || '@v2040.test' from generate_series(1, 9) n;
insert into public.staff(id, full_name, email, role, status) select ('00000000-0000-0000-0000-00000004000' || n)::uuid, 'Old Name ' || chr(64 + n::int), 'u' || n || '@v2040.test', x, case n when 9 then 'pending' else 'approved' end
  from unnest(array['administrator','registrar','finance','academic','hr','operations','viewer','tutor','viewer']) with ordinality t(x, n);
insert into public.staff_signatures(staff_id, signer_name, signer_title, image, method) values ('00000000-0000-0000-0000-000000040004', 'Old Name D', 'Academic Coordinator', 'data:image/png;base64,' || repeat('A', 240), 'drawn');
update public.staff set whatsapp_e164 = '+2348031234567', whatsapp_opt_in_at = now(), whatsapp_opt_in_source = 'x' where id = '00000000-0000-0000-0000-000000040003';

set local role authenticated;
do $$ declare t text; begin
  for n in 1..8 loop perform pg_temp.be(n);
    t := pg_temp.save(jsonb_build_object('full_name', '  New   Name ' || chr(64 + n), 'phone', '0803 123 4567', 'address', '1 Test Road'));
    insert into r select 'role ' || n || ' changes their own details', t = 'ok' and public.my_staff_details() @> jsonb_build_object('full_name', 'New Name ' || chr(64 + n), 'phone', '+2348031234567', 'address', '1 Test Road');
  end loop;
end $$;
select pg_temp.be(2);
insert into r select 'the role, status and email are left alone', pg_temp.save('{"role":"administrator","status":"pending","email":"x@y.test","id":"00000000-0000-0000-0000-000000040001"}') = 'ok';
insert into r select 'they are still what they were', public.my_staff_details()->>'email' = 'u2@v2040.test' and public.is_admin() is not true;
insert into r select 'nobody writes the staff table directly', pg_temp.try('update public.staff set full_name = ''x'' where id = auth.uid()') = 'ok';
insert into r select 'such a write changes nothing', public.my_staff_details()->>'full_name' = 'New Name B';
insert into r select 'names need letters', pg_temp.save('{"full_name":"<b>x</b>"}') like '22023%' and pg_temp.save('{"full_name":""}') like '22023%' and pg_temp.save('{"full_name":"- -"}') like '22023%' and pg_temp.save('{"full_name":"O''Neil Dr. Ada-Ngozi"}') = 'ok';
insert into r select 'numbers are checked, foreign ones are accepted', pg_temp.save('{"phone":"12"}') like '22023%' and pg_temp.save('{"phone":""}') like '22023%' and pg_temp.save('{"phone":"+234 1"}') like '22023%' and pg_temp.save('{"phone":"+44 20 7946 0958"}') = 'ok';
insert into r select 'the foreign number is kept as it was typed', public.my_staff_details()->>'phone' = '+442079460958';
insert into r select 'a long address is refused', pg_temp.save(jsonb_build_object('address', repeat('a', 251))) like '22023%' and pg_temp.save('[]') like '22023%';
select pg_temp.be(3); insert into r select 'a WhatsApp number can be removed', pg_temp.save('{"whatsapp":"08039999999"}') = 'ok' and pg_temp.save('{"whatsapp":""}') = 'ok' and pg_temp.save('{"whatsapp":"08039999999"}') = 'ok';
insert into r select 'and a new one is saved', public.my_staff_details()->>'whatsapp' = '+2348039999999';
select pg_temp.be(9); insert into r select 'an account that is not approved cannot use it', pg_temp.save('{"phone":"08031234567"}') like '42501%';
reset role;
insert into r select 'an old agreement does not follow a new number', whatsapp_opt_in_at is null from public.staff where id = '00000000-0000-0000-0000-000000040003';
insert into r select 'nobody else was changed', (select full_name = 'Old Name I' from public.staff where id = '00000000-0000-0000-0000-000000040009');
insert into r select 'the earlier signature keeps its name, the next carries the new one', (select count(*) from public.staff_signatures where staff_id = '00000000-0000-0000-0000-000000040004' and signer_name = 'Old Name D' and retired_at is not null) = 1
  and (select count(*) from public.staff_signatures where staff_id = '00000000-0000-0000-0000-000000040004' and signer_name = 'New Name D' and signer_title = 'Academic Coordinator' and retired_at is null) = 1;
insert into r select 'students see the tutor''s new name', (select full_name = 'New Name H' and phone = '+2348031234567' from public.lecturers where user_id = '00000000-0000-0000-0000-000000040008');
insert into r select 'each change is written down with the old name', exists (select 1 from public.audit_log where action = 'staff_details_changed' and actor = '00000000-0000-0000-0000-000000040004' and note like 'Name: Old Name D to New Name D.%');
insert into r select 'visitors cannot call it', not has_function_privilege('anon', 'public.my_staff_details_save(jsonb)', 'execute') and not has_function_privilege('anon', 'public.my_staff_details()', 'execute');

delete from public.email_sender;
insert into public.email_sender(provider, platform, host, port, from_email, from_name) values ('smtp', 'My Platform', 'mail.example.com', 2525, 'a@v2040.test', 'Hub');
select pg_temp.be(1); set local role authenticated;
insert into r select 'the platform and its port are shown', public.email_sender_get()->'sender' @> '{"platform":"My Platform","port":2525}'; reset role;
insert into r select 'a blocked port cannot be stored', pg_temp.try('update public.email_sender set port = 587') like '23514%';
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where ok is not true) then raise exception 'V20.40 staff detail checks failed'; end if; end $$;
rollback;
