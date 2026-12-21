-- V20.2.5: a tutor's courses are saved in one step (migration 093, admin_set_lecturer_courses).
-- Runs after every migration (scripts/test-sql.sh), inside one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
create temp table r(name text, ok boolean);
grant all on r to authenticated, anon, service_role;
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated, anon, service_role;

-- ---------- people: an academic lead (write), a viewer (read), a tutor (none); one tutor record ----------
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000025a1','acad@v2025.test'), ('00000000-0000-0000-0000-0000000025a2','view@v2025.test'),
  ('00000000-0000-0000-0000-0000000025a3','tutor@v2025.test');
insert into public.staff(id, full_name, email, role, status) values
  ('00000000-0000-0000-0000-0000000025a1','Academic Lead','acad@v2025.test','academic','approved'),
  ('00000000-0000-0000-0000-0000000025a2','Viewer','view@v2025.test','viewer','approved'),
  ('00000000-0000-0000-0000-0000000025a3','Tutor Three','tutor@v2025.test','tutor','approved');
insert into public.courses(code, name, category, fee_ngn) values
  ('V2025-CAD','AutoCAD','Beginner',1000), ('V2025-REV','Revit','Beginner',1000), ('V2025-BIM','BIM','Intermediate',1000);
with l as (insert into public.lecturers(full_name, email, user_id, is_active)
  values ('Tutor Three','tutor@v2025.test','00000000-0000-0000-0000-0000000025a3',true)
  on conflict (email) do update set user_id = excluded.user_id returning id)
  insert into ids select 'tutor', id from l;
insert into public.lecturer_courses select v, 'V2025-CAD' from ids where k = 'tutor';
insert into public.lecturer_courses select v, 'V2025-REV' from ids where k = 'tutor';

create temp view have as select coalesce(string_agg(course_code, ',' order by course_code), '') codes
  from public.lecturer_courses where lecturer_id = (select v from ids where k = 'tutor');
grant select on have to authenticated;

set local role authenticated;

-- ---------- academic lead: replace the set in one step ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000025a1',true) \g /dev/null
insert into r select 'save returns the number of courses kept',
  public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-REV',' V2025-BIM ','V2025-REV','']) = 2;
insert into r select 'unticked course removed, new course added, duplicates and blanks ignored',
  (select codes from have) = 'V2025-BIM,V2025-REV';
do $$ begin
  perform public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-CAD','NOPE-1']);
  insert into r values ('an unknown course is refused', false);
exception when others then insert into r values ('an unknown course is refused', sqlerrm like 'Unknown course: NOPE-1%'); end $$;
insert into r select 'a refused save changes nothing (no tutor left without courses)', (select codes from have) = 'V2025-BIM,V2025-REV';
do $$ begin
  perform public.admin_set_lecturer_courses(gen_random_uuid(), array['V2025-CAD']);
  insert into r values ('an unknown tutor is refused', false);
exception when others then insert into r values ('an unknown tutor is refused', sqlerrm = 'Tutor not found.'); end $$;
do $$ begin
  perform public.admin_set_lecturer_courses((select v from ids where k='tutor'), array_fill('V2025-CAD'::text, array[201]));
  insert into r values ('an oversized request is refused', false);
exception when others then insert into r values ('an oversized request is refused', sqlerrm like 'Too many courses%'); end $$;
insert into r select 'saving the same set again is allowed',
  public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-BIM','V2025-REV']) = 2;
insert into r select 'an empty list returns 0', public.admin_set_lecturer_courses((select v from ids where k='tutor'), '{}') = 0;
insert into r select 'an empty list removes every course on purpose', (select codes from have) = '';
insert into r select 'a null list is treated as empty',
  public.admin_set_lecturer_courses((select v from ids where k='tutor'), null) = 0;
select public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-CAD']) \g /dev/null

-- ---------- viewer and tutor: refused ----------
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000025a2',true) \g /dev/null
do $$ begin
  perform public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-REV']);
  insert into r values ('a read-only viewer cannot change tutor courses', false);
exception when others then insert into r values ('a read-only viewer cannot change tutor courses', sqlstate = '42501'); end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000025a3',true) \g /dev/null
do $$ begin
  perform public.admin_set_lecturer_courses((select v from ids where k='tutor'), array['V2025-REV','V2025-BIM']);
  insert into r values ('a tutor cannot change their own courses', false);
exception when others then insert into r values ('a tutor cannot change their own courses', sqlstate = '42501'); end $$;

-- ---------- results, audit and grants ----------
reset role;
insert into r select 'refused calls left the last saved set in place', (select codes from have) = 'V2025-CAD';
insert into r select 'each change is recorded in the audit log, unchanged saves are not',
  (select count(*) from public.audit_log where action = 'lecturer_courses_set' and target = (select v from ids where k='tutor')::text) = 3;
insert into r select 'audit note names the tutor and the courses',
  exists (select 1 from public.audit_log where action = 'lecturer_courses_set' and actor_name = 'Academic Lead' and note like 'Tutor Three: V2025-BIM, V2025-REV (+1 / -1)');
insert into r select 'visitors cannot call it', not has_function_privilege('anon', 'public.admin_set_lecturer_courses(uuid,text[])', 'execute');
insert into r select 'signed-in staff can call it (the function checks the permission)', has_function_privilege('authenticated', 'public.admin_set_lecturer_courses(uuid,text[])', 'execute');
insert into r select 'it runs with a pinned search_path',
  exists (select 1 from pg_proc where oid = 'public.admin_set_lecturer_courses(uuid,text[])'::regprocedure and prosecdef
          and exists (select 1 from unnest(proconfig) c where c like 'search_path=%'));

select case when ok then 'PASS ' else 'FAIL ' end || name from r order by name;
do $$ begin if exists (select 1 from r where not ok) then raise exception 'V20.2.5 regression failures'; end if; end $$;
rollback;
