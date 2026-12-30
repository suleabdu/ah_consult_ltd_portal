-- V20.35: deleting people who were not admitted, by an administrator or by the nightly rule (125). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000036' || p)::uuid $$;
create function pg_temp.act(p text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(p)::text, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(p), 'role', 'authenticated')::text, true) $$;
create function pg_temp.here(p text) returns boolean language sql as $$ select exists (select 1 from public.applications where id = pg_temp.id(p)) $$;
insert into r select 'the rule starts on, with 6 days, and replaces the old one', (select enabled and months = 6 from public.retention_rules where key = 'not_admitted') and not exists (select 1 from public.retention_rules where key = 'unpaid_applications');
delete from public.applications where admission_decision <> 'approved' and created_at < now() - interval '1 day' and not exists (select 1 from public.payments p where p.application_id = applications.id);
insert into auth.users(id, email) select pg_temp.id(x), 'u' || x || '@v2036.test' from unnest(array['a1','a2','c1','c2','c3','c4','c5','c6','c7','c8','c9']) x;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a1'),'Admin','ua1@v2036.test','administrator','approved'), (pg_temp.id('a2'),'Registrar','ua2@v2036.test','registrar','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2036A','Alpha','V2036',1000);
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b1'),'V2036',2040,1,now() - interval '30 days',now() - interval '1 day',false);
insert into public.applications(id, user_id, intake_id, status, total_ngn, form_data, passport_path, admission_decision, student_id, created_at, submitted_at, reviewed_at, payment_claimed_at, admin_archived_at)
select pg_temp.id(x), pg_temp.id(x), pg_temp.id('b1'), st, 1000, '{"surname":"One","firstName":"Ada"}', x || '/p.jpg', dec, sid, now() - age, case when sub then now() - age end, rev, claim, arch from (values
  ('c1','expired','pending',null,interval '7 days',false,null::timestamptz,null::timestamptz,null::timestamptz),
  ('c2','pending_payment','pending',null,interval '5 days',false,null,null,null),
  ('c3','submitted','pending',null,interval '40 days',true,null,null,null),
  ('c4','submitted','rejected','V2036-4',interval '40 days',true,now() - interval '7 days',null,null),
  ('c5','submitted','rejected',null,interval '40 days',true,now() - interval '2 days',null,null),
  ('c6','expired','pending',null,interval '40 days',false,null,now() - interval '39 days',null),
  ('c7','expired','pending',null,interval '40 days',false,null,null,null),
  ('c8','expired','pending',null,interval '40 days',false,null,null,now() - interval '30 days'),
  ('c9','submitted','approved','V2036-9',interval '40 days',true,now() - interval '39 days',null,null)) v(x, st, dec, sid, age, sub, rev, claim, arch);
update public.application_state_history h set created_at = a.created_at from public.applications a where a.id = h.application_id and a.intake_id = pg_temp.id('b1');
insert into public.application_courses(application_id, course_code, fee_ngn) select id, 'V2036A', 1000 from public.applications where intake_id = pg_temp.id('b1');
insert into public.payments(application_id, reference, expected_ngn, paid_ngn) values (pg_temp.id('c7'),'V2036-PAY',1000,1000);
insert into public.student_portal_transitions(user_id, application_id) values (pg_temp.id('c4'), pg_temp.id('c4'));

select pg_temp.act('a2');
insert into r select 'only an administrator deletes or sees the days left', pg_temp.try($q$select public.admin_delete_nonadmitted(pg_temp.id('c1'), 'x', 'reason')$q$) like '42501%' and pg_temp.try('select public.applicants_clearing()') like '42501%' and pg_temp.try($q$select public.retention_save('not_admitted',9,true)$q$) like '42501%';
insert into r select 'the inner parts are closed to pages', not has_function_privilege('authenticated','public.application_remove(uuid,uuid,text)','execute') and not has_function_privilege('authenticated','public.not_admitted_due(timestamptz)','execute') and not has_function_privilege('anon','public.applicants_clearing()','execute') and not has_function_privilege('authenticated','public.retention_apply(text,integer,boolean)','execute');
select pg_temp.act('a1');
create temp table c as select public.applicants_clearing() j;
insert into r select 'days left are shown', j->>'on' = 'true' and j->>'days' = '6' and j->'rows'->(pg_temp.id('c1')::text)->>'left' = '0' and j->'rows'->(pg_temp.id('c2')::text)->>'left' = '1' and j->'rows'->(pg_temp.id('c5')::text)->>'left' = '4' from c;
insert into r select 'and why a record is kept', j->'rows'->(pg_temp.id('c3')::text)->>'kept' = 'Waiting for a decision' and j->'rows'->(pg_temp.id('c6')::text)->>'kept' = 'Says they paid' and j->'rows'->(pg_temp.id('c7')::text)->>'kept' = 'A payment is recorded' and not j->'rows' ? pg_temp.id('c9')::text from c;
insert into r select 'the period can be 1 to 365 days', pg_temp.try($q$select public.retention_save('not_admitted',0,true)$q$) like '22023%365 days%' and pg_temp.try($q$select public.retention_save('not_admitted',366,true)$q$) like '22023%' and pg_temp.try($q$select public.retention_save('not_admitted',30,true)$q$) = 'ok' and public.retention_count('not_admitted',6) = 2;
select public.retention_save('not_admitted',6,false); select public.retention_run();
insert into r select 'switched off, nothing is deleted', pg_temp.here('c1');
select public.retention_save('not_admitted',6,true); select public.retention_run();
insert into r select 'unpaid and rejected records go after 6 quiet days, also with student access', not pg_temp.here('c1') and not pg_temp.here('c4') and not exists (select 1 from public.student_portal_transitions where user_id = pg_temp.id('c4'));
insert into r select 'recent, waiting, claimed, paid, archived and admitted records stay', bool_and(pg_temp.here(x)) from unnest(array['c2','c3','c5','c6','c7','c8','c9']) x;
insert into r select 'the photo is queued, the register and the activity log are written', (select count(*) = 2 from public.file_cleanup_queue where path in ('c1/p.jpg','c4/p.jpg')) and (select count(*) = 2 from public.application_erasure_register where application_id in (pg_temp.id('c1'), pg_temp.id('c4')) and actor is null) and exists (select 1 from public.audit_log where action = 'retention.applied' and target = 'not_admitted' and note like '2 not admitted%6 days%');
insert into r select 'the sign-in accounts stay', (select count(*) = 2 from auth.users where id in (pg_temp.id('c1'), pg_temp.id('c4')));

insert into r select 'an admitted student is never deleted', pg_temp.try($q$select public.admin_delete_nonadmitted(pg_temp.id('c9'), 'V2036-9', 'Deleted by mistake')$q$) like '23514 CURRENTLY_ADMITTED%' and pg_temp.here('c9');
insert into r select 'the wrong reference is refused', pg_temp.try($q$select public.admin_delete_nonadmitted(pg_temp.id('c7'), 'WRONG', 'x')$q$) like '22023%';
select public.admin_delete_nonadmitted(pg_temp.id('c7'), upper(left(pg_temp.id('c7')::text, 8)), null);
insert into r select 'an administrator can delete at once, without a reason; the payment stays', not pg_temp.here('c7') and exists (select 1 from public.payments where reference = 'V2036-PAY' and application_id is null) and exists (select 1 from public.audit_log where action = 'application_deleted' and actor = pg_temp.id('a1') and note like 'Not admitted | preserved payments: 1%');
select case when ok then 'PASS ' else 'FAIL ' end || name from r;
do $$ begin if exists (select 1 from r where not coalesce(ok, false)) then raise exception 'V20.35 deletion checks failed'; end if; end $$;
rollback;
