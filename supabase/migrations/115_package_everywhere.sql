-- Migration 115 (V20.30): one price rule for every way of registering a student, so the Full Package and extra courses
-- work the same online, in the bulk upload and in "Add a student".
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  p_was := replace(p_was, chr(13), ''); p_now := replace(p_now, chr(13), '');
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. the price rule ----------
-- Without a package every course is charged at its own fee. With one, there must be one course from every category the
-- package covers (or as many as its limit allows) for the package fee, and any extra course is charged at its own fee.
-- Gives {"ok":true,"total":…,"package":…,"lines":[{course_code,fee_ngn,extra}]} or {"ok":false,"reason":…}.
create or replace function public.price_courses(p_package text, p_courses text[], p_extra text[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare pkg public.packages%rowtype; main text[]; ext text[]; bad text; cats text[]; have text[]; need int; total bigint; lines jsonb;
begin
  main := array(select distinct upper(trim(x)) from unnest(coalesce(p_courses, '{}')) x where trim(x) <> '');
  ext := array(select distinct upper(trim(x)) from unnest(coalesce(p_extra, '{}')) x where trim(x) <> '');
  if cardinality(main) = 0 then return jsonb_build_object('ok', false, 'reason', 'Choose at least one course.'); end if;
  if cardinality(main) + cardinality(ext) > 20 then return jsonb_build_object('ok', false, 'reason', 'Choose up to 20 courses.'); end if;
  select string_agg(x, ', ' order by x) into bad from unnest(main || ext) x where not exists (select 1 from public.courses c where upper(c.code) = x and c.is_active and c.workflow_status = 'published');
  if bad is not null then return jsonb_build_object('ok', false, 'reason', 'Not a published course: ' || bad || '.'); end if;
  select string_agg(x, ', ' order by x) into bad from unnest(main) x where x = any(ext);
  if bad is not null then return jsonb_build_object('ok', false, 'reason', 'Listed twice, as a course and as an extra course: ' || bad || '.'); end if;
  if nullif(trim(coalesce(p_package, '')), '') is null then
    if cardinality(ext) > 0 then return jsonb_build_object('ok', false, 'reason', 'Extra courses go with a package. Without one, put every course under courses.'); end if;
    select coalesce(sum(fee_ngn), 0), jsonb_agg(jsonb_build_object('course_code', code, 'fee_ngn', coalesce(fee_ngn, 0), 'extra', false) order by code) into total, lines from public.courses where upper(code) = any(main);
    return jsonb_build_object('ok', true, 'total', total, 'package', null, 'lines', lines);
  end if;
  select * into pkg from public.packages where upper(code) = upper(trim(p_package)) and is_active;
  if not found then return jsonb_build_object('ok', false, 'reason', 'This package is unavailable.'); end if;
  select string_agg(code, ', ' order by code) into bad from public.courses where upper(code) = any(main) and not coalesce(in_full_package, false);
  if bad is not null then return jsonb_build_object('ok', false, 'reason', 'Not part of the ' || pkg.name || ': ' || bad || '.'); end if;
  select category || ' (' || string_agg(code, ', ' order by code) || ')' into bad from public.courses where upper(code) = any(main) group by category having count(*) > 1 order by category limit 1;
  if bad is not null then return jsonb_build_object('ok', false, 'reason', 'The ' || pkg.name || ' covers one course from each category. There is more than one from ' || bad || '. Keep one and make the other an extra course.'); end if;
  cats := array(select distinct category from public.courses where in_full_package and is_active and workflow_status = 'published' order by category);
  have := array(select category from public.courses where upper(code) = any(main));
  need := least(coalesce(nullif(pkg.max_courses, 0), cardinality(cats)), cardinality(cats));
  if cardinality(main) > need then return jsonb_build_object('ok', false, 'reason', 'The ' || pkg.name || ' covers ' || need || ' courses. Make the others extra courses.'); end if;
  if cardinality(main) < need then
    select string_agg(x, ', ' order by x) into bad from unnest(cats) x where x <> all(have);
    return jsonb_build_object('ok', false, 'reason', 'The ' || pkg.name || ' needs ' || need || ' courses, one from each category. Choose one from: ' || bad || '.');
  end if;
  select coalesce(sum(fee_ngn) filter (where upper(code) = any(ext)), 0) + coalesce(pkg.fee_ngn, 0),
    jsonb_agg(jsonb_build_object('course_code', code, 'fee_ngn', case when upper(code) = any(ext) then coalesce(fee_ngn, 0) else 0 end, 'extra', upper(code) = any(ext)) order by upper(code) = any(ext), code)
    into total, lines from public.courses where upper(code) = any(main || ext);
  return jsonb_build_object('ok', true, 'total', total, 'package', pkg.code, 'lines', lines);
end $$;
comment on function public.price_courses(text, text[], text[]) is 'The one rule for what a choice of courses costs, with or without a package. Used online, in the bulk upload and in Add a student.';

-- The same rule for a whole upload in one call; the answers come back in the order asked.
create or replace function public.price_course_rows(p_rows jsonb)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.price_courses(x->>'package', array(select jsonb_array_elements_text(coalesce(x->'courses', '[]'))), array(select jsonb_array_elements_text(coalesce(x->'extra', '[]')))) order by n), '[]')
    from jsonb_array_elements(p_rows) with ordinality r(x, n) $$;
revoke all on function public.price_courses(text, text[], text[]), public.price_course_rows(jsonb) from public, anon, authenticated;
grant execute on function public.price_courses(text, text[], text[]), public.price_course_rows(jsonb) to service_role;

-- ---------- 2. bulk upload ----------
-- The full name is put together with brackets, so that it is text and text.
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', $a$r.data->>'first_name'||' '||r.data->>'surname'$a$, $b$(r.data->>'first_name')||' '||(r.data->>'surname')$b$);
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', 'fullname text; app jsonb;', 'fullname text; app jsonb; priced jsonb;');
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', $a$ select count(*),coalesce(sum(fee_ngn),0) into n,total from public.courses
  where code=any(codes) and is_active=true and workflow_status='published';
 if n<>cardinality(codes) or total<=0 then raise exception 'Course availability changed; run a new preview'; end if;$a$,
$b$ priced:=public.price_courses(r.data->>'package',codes,array(select jsonb_array_elements_text(coalesce(r.data->'extra_codes','[]'))));
 if not (priced->>'ok')::boolean then raise exception 'Course availability changed; run a new preview. %',priced->>'reason'; end if;
 total:=(priced->>'total')::integer;
 if total<=0 then raise exception 'Course availability changed; run a new preview'; end if;$b$);
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', $a$insert into public.applications(user_id,intake_id,status,total_ngn,form_data,idempotency_key)
  values(p_user,i.id,'draft',total,app,$a$, $b$insert into public.applications(user_id,intake_id,status,total_ngn,package_code,form_data,idempotency_key)
  values(p_user,i.id,'draft',total,priced->>'package',app,$b$);
select pg_temp.patch('public.ahct_import_application_row(uuid,integer,uuid,uuid)', $a$select a_id,code,fee_ngn from public.courses where code=any(codes);$a$,
  $b$select a_id,x->>'course_code',(x->>'fee_ngn')::integer from jsonb_array_elements(priced->'lines') x;$b$);

-- ---------- 3. add a student ----------
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', 'codes text[]; bad text; total int;', 'codes text[]; bad text; priced jsonb; total int;');
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', $a$  select string_agg(x, ', ') into bad from unnest(codes) x where not exists (select 1 from public.courses c where c.code = x and c.is_active and c.workflow_status = 'published');
  if bad is not null then raise exception using errcode = '22023', message = 'Not a published course: ' || bad || '.'; end if;
  select coalesce(sum(fee_ngn), 0) into total from public.courses where code = any(codes);$a$,
$b$  priced := public.price_courses(p_data->>'package', codes, array(select jsonb_array_elements_text(case when jsonb_typeof(p_data->'extra') = 'array' then p_data->'extra' else '[]' end)));
  if not (priced->>'ok')::boolean then raise exception using errcode = '22023', message = priced->>'reason'; end if;
  total := (priced->>'total')::int; codes := array(select x->>'course_code' from jsonb_array_elements(priced->'lines') x);$b$);
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', 'applications(user_id, intake_id, status, total_ngn, submitted_at,', 'applications(user_id, intake_id, status, total_ngn, package_code, submitted_at,');
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', $a$'submitted', total, now(),$a$, $b$'submitted', total, priced->>'package', now(),$b$);
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', 'select app, code, fee_ngn from public.courses where code = any(codes);', $b$select app, x->>'course_code', (x->>'fee_ngn')::int from jsonb_array_elements(priced->'lines') x;$b$);
select pg_temp.patch('public.office_add_student(uuid,uuid,jsonb)', $a$array_to_string(codes, ', '), total,$a$, $b$array_to_string(codes, ', ') || coalesce(' (' || (select name from public.packages where code = priced->>'package') || ')', ''), total,$b$);
