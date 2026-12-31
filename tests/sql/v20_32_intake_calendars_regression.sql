-- V20.32: a calendar for each intake, planning that is never stopped, extending and going on with a reason (121). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean); grant all on r to authenticated, anon;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.id(p text, n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-000000032' || p || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true) from (select pg_temp.id('a', n)::text u) x $$;
create function pg_temp.adm(i int) returns public.academic_calendar_periods language sql security definer as $$ select p from public.academic_calendar_periods p where intake_id = pg_temp.id('b', i) and kind = 'admissions' $$;
create function pg_temp.lecture(i int, at timestamptz) returns text language sql as $$ select pg_temp.try(format('insert into public.lectures(lecturer_id, course_code, title, held_at, intake_id) select id, %L, %L, %L, %L from public.lecturers where user_id = %L', 'V2032A', 'Walls', at, pg_temp.id('b', i), pg_temp.id('a',5))) $$;
insert into auth.users(id, email) select pg_temp.id('a', n), 'u' || n || '@v2032.test' from generate_series(1, 7) n;
insert into public.staff(id, full_name, email, role, status) values (pg_temp.id('a',1),'Ada Admin','u1@v2032.test','administrator','approved'), (pg_temp.id('a',2),'Cole Coordinator','u2@v2032.test','academic','approved'),
  (pg_temp.id('a',3),'Reg Registrar','u3@v2032.test','registrar','approved'), (pg_temp.id('a',4),'Fin Finance','u4@v2032.test','finance','approved'), (pg_temp.id('a',5),'Tom Tutor','u5@v2032.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values ('V2032A','Revit Beginner','V2032',1000);
insert into public.lecturer_courses(lecturer_id, course_code) select id, 'V2032A' from public.lecturers where user_id = pg_temp.id('a',5);
select set_config('ahct.calendar_publish', 'on', true); update public.academic_calendars set status = 'archived' where status = 'published'; select set_config('ahct.calendar_publish', 'off', true);
update public.portal_rules set calendar_required = true;

-- ---------- intakes ----------
select pg_temp.be(3); set local role authenticated;
insert into r select 'the registrar creates intakes with no calendar at all', pg_temp.try(format('insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (%L, %L, 2041, 1, now() - interval %L, now() + interval %L, true), (%L, %L, 2041, 2, now() + interval %L, now() + interval %L, true)', pg_temp.id('b',1), 'V2032 one', '9 days', '5 days', pg_temp.id('b',2), 'V2032 two', '100 days', '120 days')) = 'ok'; reset role;
insert into r select 'each starts a draft calendar with its own admissions period', count(*) = 2 and bool_and(c.status = 'draft' and p.kind = 'admissions' and p.starts_at = i.opens_at and p.ends_at = i.closes_at) from public.academic_calendars c join public.intakes i on i.id = c.intake_id join public.academic_calendar_periods p on p.calendar_id = c.id where i.label like 'V2032%';
select pg_temp.be(3); set local role authenticated;
select public.admin_update_intake(pg_temp.id('b',1), 'V2032 one', now() - interval '40 days', now() + interval '6 days'); reset role;
insert into r select 'new intake dates move the period, and the calendar stretches to fit', (pg_temp.adm(1)).ends_at = now() + interval '6 days' and c.starts_on = (((now() - interval '40 days') at time zone 'Africa/Lagos')::date) from public.academic_calendars c where intake_id = pg_temp.id('b',1);

-- ---------- several calendars at once ----------
create temp table cal as select intake_id, id from public.academic_calendars where intake_id in (pg_temp.id('b',1), pg_temp.id('b',2)); grant select on cal to authenticated;
select pg_temp.be(2); set local role authenticated;
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) select id, 'teaching', 'Teaching', now() - interval '20 days', now() - interval '2 days' from cal where intake_id = pg_temp.id('b',1);
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) select id, 'teaching', 'Teaching', now() + interval '130 days', now() + interval '400 days' from cal where intake_id = pg_temp.id('b',2);
insert into r select 'a period outside the calendar stretches it', ends_on = ((now() + interval '400 days' - interval '1 second') at time zone 'Africa/Lagos')::date from public.academic_calendars where intake_id = pg_temp.id('b',2);
select public.academic_calendar_set_status(id, 'published') from cal;
insert into r select 'both calendars are published together', count(*) = 2 from public.academic_calendars where status = 'published';
insert into r select 'staff get every published calendar, the running one first', jsonb_array_length(x->'calendars') = 2 and x->'calendar'->>'intake' = 'V2032 one' from (select public.academic_calendar_published() x) q;
insert into public.academic_calendars(id, title, session_label, starts_on, ends_on, intake_id) values (pg_temp.id('d',1), 'Second try', 'V2032', current_date, current_date + 30, pg_temp.id('b',1));
insert into public.academic_calendar_periods(calendar_id, kind, title, starts_at, ends_at) values (pg_temp.id('d',1), 'event', 'Open day', now(), now() + interval '1 day');
select public.academic_calendar_set_status(pg_temp.id('d',1), 'published');
insert into r select 'publishing replaces only the calendar of the same intake', (select status from public.academic_calendars where id = (select id from cal where intake_id = pg_temp.id('b',1))) = 'archived' and (select status from public.academic_calendars where id = (select id from cal where intake_id = pg_temp.id('b',2))) = 'published';
select public.academic_calendar_set_status((select id from cal where intake_id = pg_temp.id('b',1)), 'published');
insert into r select 'dates and periods move together', x->>'outside' = '0'  from (select public.academic_calendar_save(pg_temp.id('d',1), jsonb_build_object('session_label','V2032','title','Second try','starts_on',current_date + 10,'ends_on',current_date + 60,'move',true)) x) q;
insert into r select 'by as many days as the start date', starts_at = now() + interval '10 days' from public.academic_calendar_periods where calendar_id = pg_temp.id('d',1);
insert into r select 'dates that leave a period outside are still saved, and it says so', x->>'outside' = '1' from (select public.academic_calendar_save(pg_temp.id('d',1), jsonb_build_object('session_label','V2032','title','Second try','starts_on',current_date + 30,'ends_on',current_date + 60)) x) q; reset role;

-- ---------- work follows the calendar of its own intake ----------
select pg_temp.be(5); set local role authenticated;
insert into r select 'a tutor is stopped outside the period of that intake', pg_temp.lecture(1, now() + interval '1 day') like 'P0001 The academic calendar has no teaching%this lecture cannot go ahead yet%' and pg_temp.lecture(1, now() + interval '140 days') like 'P0001%' and pg_temp.lecture(2, now() + interval '140 days') = 'ok';
insert into r select 'and can neither extend the calendar nor go on outside it', pg_temp.try('select public.academic_calendar_override(''Because I must'')') like '42501%' and pg_temp.try(format('select public.academic_calendar_extend(%L, now())', '{teaching}')) like '42501%' and pg_temp.try('select public.academic_calendar_save(null, ''{}'')') like '42501%' and pg_temp.try('select * from public.academic_calendar_overrides') like '42501%'; reset role;
select pg_temp.be(2); set local role authenticated;
insert into r select 'the coordinator extends the nearest period', x->>'title' = 'Teaching' and (x->>'ends_at')::timestamptz > now() + interval '6 days' and (x->>'ends_at')::timestamptz <= now() + interval '8 days' from (select public.academic_calendar_extend('{teaching,ca,orientation}', now(), null, pg_temp.id('b',1)) x) q;
insert into r select 'an odd request is refused', pg_temp.try(format('select public.academic_calendar_extend(%L, now())', '{admissions}')) like '22023%' and pg_temp.try(format('select public.academic_calendar_extend(%L, now() + interval %L)', '{teaching}', '9 years')) like '22023%'; reset role;
select pg_temp.be(5); set local role authenticated;
insert into r select 'and the tutor can go on', pg_temp.lecture(1, now() + interval '1 day') = 'ok'; reset role;
select pg_temp.be(1); set local role authenticated;
insert into r select 'an administrator is told first', pg_temp.lecture(1, now() + interval '60 days') like 'P0001%';
insert into r select 'needs a reason', pg_temp.try('select public.academic_calendar_override(''no'')') like '22023%' and pg_temp.try('select public.academic_calendar_override(''Make-up class for the storm day'')') = 'ok';
insert into r select 'and then goes on', pg_temp.lecture(1, now() + interval '60 days') = 'ok';
insert into r select 'what falls outside is listed with what Extend needs', count(*) = 1 and bool_and(c->>'intake' = pg_temp.id('b',1)::text and c->'kinds' ? 'teaching') from jsonb_array_elements(public.academic_calendar_conflicts()) c where c->>'course' = 'V2032A'; reset role;
insert into r select 'the reason is in the activity log', count(*) = 1 from public.audit_log where action = 'academic_calendar_override' and note like '%storm day%';
update public.academic_calendar_overrides set until = now() - interval '1 second';
select pg_temp.be(1); set local role authenticated; insert into r select 'the time runs out', pg_temp.lecture(1, now() + interval '61 days') like 'P0001%';
select public.portal_rule_save('calendar_required', false, 'Between sessions');
insert into r select 'one switch turns the rule off', pg_temp.lecture(1, now() + interval '61 days') = 'ok'; reset role;

-- ---------- who sees it ----------
select pg_temp.be(4); set local role authenticated;
insert into r select 'finance is told the published dates, and the tables stay closed (135)', jsonb_array_length(public.academic_calendar_published()->'calendars') > 0 and (select count(*) from public.academic_calendars) = 0; reset role;
insert into public.applications(id, user_id, intake_id, status, admission_decision, pay_reference, total_ngn, form_data) values (pg_temp.id('c',1), pg_temp.id('a',6), pg_temp.id('b',2), 'submitted', 'approved', 'V2032-PAY', 1000, '{}');
select pg_temp.be(6); set local role authenticated;
insert into r select 'a student sees the calendar of their own intake only', jsonb_array_length(x->'calendars') = 1 and x->'calendar'->>'intake' = 'V2032 two' from (select public.academic_calendar_published() x) q; reset role;
insert into r select 'signed-out visitors cannot read it', not has_function_privilege('anon', 'public.academic_calendar_published()', 'execute');
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values (pg_temp.id('b',3), 'V2032 three', 2042, 1, now(), now() + interval '9 days', true); delete from public.intakes where id = pg_temp.id('b',3);
insert into r select 'deleting an unused intake takes its draft calendar with it', not exists (select 1 from public.academic_calendars where title like '%V2032 three');

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by ok;
do $$ begin if exists (select 1 from r where ok is distinct from true) then raise exception 'V20.32 calendar checks failed: %', (select string_agg(name, '; ') from r where ok is distinct from true); end if; end $$;
rollback;
