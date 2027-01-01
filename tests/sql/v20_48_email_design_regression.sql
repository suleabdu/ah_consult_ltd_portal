-- V20.48: one design for every email (144). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, service_role, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.be(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select '00000000-0000-0000-0000-00000004800' || n u) x $$;
insert into auth.users(id, email) select ('00000000-0000-0000-0000-00000004800' || n)::uuid, 'u' || n || '@v2048.test' from generate_series(1, 2) n;
insert into public.staff(id, full_name, email, role, status) values ('00000000-0000-0000-0000-000000048001','Admin','u1@v2048.test','administrator','approved'), ('00000000-0000-0000-0000-000000048002','Ops','u2@v2048.test','operations','approved')
  on conflict (id) do update set role = excluded.role, status = excluded.status;
delete from public.email_design;
create function pg_temp.d(more jsonb) returns jsonb language sql as $$ select jsonb_build_object('style','band','align','center','color','#17212b','show_logo',true,'logo_path',null,'name','AH  Student Hub','tagline','','greeting','Dear {name},','closing',E'Kind regards,\r\nThe office','note','','show',jsonb_build_array('email','address','other'),'extra','x') || more $$;
grant execute on all functions in schema pg_temp to authenticated, service_role, anon;

set local role service_role;
insert into r select 'without a saved design the default is used', (public.email_design_now()->'design') ->> 'color' = '#945f08' and public.email_design_now()->'contact' ? 'phone';
reset role; select pg_temp.be(2); set local role authenticated;
insert into r select 'only an administrator sees or changes the design', pg_temp.try('select public.email_design_get()') like '42501%' and pg_temp.try('select public.email_design_save(pg_temp.d(''{}''))') like '42501%' and pg_temp.try('select public.email_design_undo()') like '42501%';
insert into r select 'the table and the inner functions are closed', pg_temp.try('select 1 from public.email_design') like '42501%' and pg_temp.try('select public.email_design_now()') like '42501%';
select pg_temp.be(1);
insert into r select 'there is nothing to undo at first', pg_temp.try('select public.email_design_undo()') like 'P0002%';
insert into r select 'a design is saved, tidied, and unknown parts are dropped', v->'design'->>'style' = 'band' and v->'design'->>'name' = 'AH Student Hub' and v->'design'->>'closing' = E'Kind regards,\nThe office' and v->'design'->'show' = '["address","email"]' and not v->'design' ? 'extra' and (v->>'undo')::boolean from (select public.email_design_save(pg_temp.d('{}')) v) x;
insert into r select 'what does not fit is refused: ' || bad, pg_temp.try(format('select public.email_design_save(pg_temp.d(%L))', bad)) like '22023%' from unnest(array['{"color":"red;x"}','{"style":"x"}','{"logo_path":"https://evil.test/x.png"}','{"logo_path":"email/../x.png"}','{"show_logo":"yes"}','{"show_logo":false,"name":""}','{"color":null}']) bad;
insert into r select 'a text that is too long is refused', pg_temp.try('select public.email_design_save(pg_temp.d(jsonb_build_object(''note'', repeat(''x'', 301))))') like '22023%';
insert into r select 'an uploaded logo is accepted', public.email_design_save(pg_temp.d('{"logo_path":"email/0f8fad5b-d9cb-469f-a165-70867728950e.png"}'))->'design'->>'logo_path' like 'email/%';
insert into r select 'undo puts the earlier design back', public.email_design_undo()->'design'->'logo_path' = 'null'::jsonb;
reset role;
insert into r select 'every change is in the activity log', (select count(*) = 3 from public.audit_log where action = 'email_design_changed' and actor = '00000000-0000-0000-0000-000000048001');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
rollback;
