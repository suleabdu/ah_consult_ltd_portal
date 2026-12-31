-- V20.41: one form for a student's details, extra courses only during the current intake, and calendar dates for every staff role.
create or replace function pg_temp.patch135(p_fn text, p_was text, p_now text, p_times int default 1) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> p_times then raise exception 'patch % : expected % match(es) for %', p_fn, p_times, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. a student adds a course only until the next intake opens ----------
-- Staff can still add a course (admin_add_course), and the paid courses of a Full Package are not affected.
create or replace function public.newer_open_intake(p_application uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select n.label from public.applications a join public.intakes i on i.id = a.intake_id
    join public.intakes n on (n.year, n.month) > (i.year, i.month) and n.is_active and n.archived_at is null and coalesce(n.opens_at, now()) <= now()
   where a.id = p_application order by n.year desc, n.month desc limit 1 $$;
create or replace function public.student_addition_block(p_application uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.course_addition_block(p_application), (select 'The ' || n || ' intake has started, so courses are no longer added to your current one. To take another course, apply for a new intake.' from public.newer_open_intake(p_application) n where n is not null)) $$;
revoke all on function public.newer_open_intake(uuid), public.student_addition_block(uuid) from public, anon, authenticated;
select pg_temp.patch135('public.student_course_addition_eligibility(uuid)', 'why := public.course_addition_block(a.id);', 'why := public.student_addition_block(a.id);');
select pg_temp.patch135('public.student_course_addition_eligibility(uuid)', $a$'intake_label', a.label,$a$, $b$'intake_label', a.label, 'new_intake', public.newer_open_intake(a.id),$b$);
select pg_temp.patch135('public.student_course_addition_options(uuid)', 'and public.course_addition_block(ap.id) is null', 'and public.student_addition_block(ap.id) is null');
select pg_temp.patch135('public.request_course_addition(uuid,text)', 'public.course_addition_block(a.id)', 'public.student_addition_block(a.id)', 2);

-- ---------- 2. one form for a student's details ----------
-- Contact details and anything that is still empty are saved at once. A change to a name, birth date, gender or photo that is
-- already on record is printed on documents, so it waits for the registrar. No file and no reason is asked for.
create or replace function public.student_update_profile(p_application uuid, p_details jsonb default '{}', p_photo text default null)
 returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; w public.profile_changes%rowtype; saved jsonb := '{}'; fill jsonb := '{}'; ask jsonb := '{}'; k text; v text; was text; known text; pic text := p_photo; pic_saved boolean := false;
begin
  select * into a from public.applications where id = p_application and user_id = auth.uid() and admission_decision = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'Only an admitted student can change these details.'; end if;
  if not (select open from public.profile_change_switch) then raise exception using errcode = '42501', message = 'Changes are closed for now. Please contact the training office.'; end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then raise exception using errcode = '22023', message = 'The details were not received. Please try again.'; end if;
  if not public.check_rate_limit('profile:' || auth.uid(), 20, 86400) then raise exception using errcode = '54000', message = 'You have changed your details many times today. Try again tomorrow.'; end if;
  foreach k in array array['firstName', 'otherNames', 'surname', 'dob', 'gender'] loop
    if not p_details ? k then continue; end if;
    v := btrim(regexp_replace(coalesce(p_details->>k, ''), '\s+', ' ', 'g')); was := coalesce(a.form_data->>k, '');
    if v = was then continue; end if;
    if k in ('firstName', 'surname', 'otherNames') and (length(v) > 80 or v ~ '[<>0-9@{}\\/|]' or (k <> 'otherNames' and length(v) < 2)) then raise exception using errcode = '22023', message = 'Enter the name in letters, as it is on your ID.';
    elsif k = 'dob' and not public.eligible_applicant_dob(v) then raise exception using errcode = '22023', message = 'Enter a valid date of birth. Students must be at least 16 years old.';
    elsif k = 'gender' and v not in ('Male', 'Female') then raise exception using errcode = '22023', message = 'Select your gender.'; end if;
    if was = '' and k in ('dob', 'gender') then fill := fill || jsonb_build_object(k, jsonb_build_array('', v)); else ask := ask || jsonb_build_object(k, jsonb_build_array(was, v)); end if;
  end loop;
  -- An empty first name or surname that only repeats the name on the account is not a change of name.
  if ask ?| array['firstName', 'surname'] and not ask ? 'otherNames' then
    select full_name into known from public.profiles where id = auth.uid();
    if not exists (select 1 from jsonb_each(ask) x where x.key in ('firstName', 'surname') and x.value->>0 <> '') and (select array_agg(t order by t) from regexp_split_to_table(lower(btrim(coalesce(known, ''))), '\s+') t)
       = (select array_agg(t order by t) from regexp_split_to_table(lower(btrim(concat_ws(' ', coalesce(ask->'firstName'->>1, a.form_data->>'firstName'), nullif(a.form_data->>'otherNames', ''), coalesce(ask->'surname'->>1, a.form_data->>'surname')))), '\s+') t) then
      select fill || coalesce(jsonb_object_agg(x.key, x.value), '{}') into fill from jsonb_each(ask) x where x.key in ('firstName', 'surname'); ask := ask - 'firstName' - 'surname';
    end if;
  end if;
  saved := public.student_save_contact(a.id, (select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(p_details) where key in ('phone', 'whatsapp', 'address', 'state', 'education', 'occupation')));
  if fill <> '{}' then
    update public.applications set form_data = coalesce(form_data, '{}') || (select jsonb_object_agg(key, value->1) from jsonb_each(fill)) where user_id = auth.uid() and status in ('submitted', 'under_review', 'approved');
    insert into public.profile_changes(user_id, application_id, kind, status, changes) values (auth.uid(), a.id, 'contact', 'saved', fill);
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'profile_details_filled', coalesce(a.student_id, a.id::text), 'Filled in: ' || (select string_agg(x, ', ') from jsonb_object_keys(fill) x));
  end if;
  if pic is not null and (a.passport_path is null or coalesce(a.photo_change_until > now(), false)) then perform public.student_photo_saved(a.id, pic); pic := null; pic_saved := true; end if;
  if pic is not null and (pic not like auth.uid() || '/' || a.id || '/change-%' or not exists (select 1 from storage.objects where bucket_id = 'passports' and name = pic) or exists (select 1 from public.profile_changes where photo_path = pic)) then raise exception using errcode = '22023', message = 'The photo was not received. Please try again.'; end if;
  if ask <> '{}' or pic is not null then
    -- A request that is still waiting is replaced by one that holds both changes, so the registrar never decides on an old copy.
    update public.profile_changes set status = 'cancelled', decided_at = now() where user_id = auth.uid() and status = 'pending' returning * into w;
    insert into public.profile_changes(user_id, application_id, kind, status, changes, reason, proof_path, photo_path, old_photo_path)
      values (auth.uid(), a.id, 'identity', 'pending', coalesce(w.changes, '{}') || ask, w.reason, w.proof_path, coalesce(pic, w.photo_path), case when coalesce(pic, w.photo_path) is not null then a.passport_path end);
    insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'profile_change_asked', coalesce(a.student_id, a.id::text), 'Asked to change: ' || concat_ws(', ', (select string_agg(x, ', ') from jsonb_object_keys(ask) x), case when pic is not null then 'photo' end));
  end if;
  return jsonb_build_object('saved', (select coalesce(jsonb_agg(x), '[]') from jsonb_object_keys(saved || fill) x), 'waiting', (select coalesce(jsonb_agg(x), '[]') from jsonb_object_keys(ask) x), 'photo', case when pic_saved then 'saved' when pic is not null then 'waiting' end);
end $$;
revoke all on function public.student_update_profile(uuid, jsonb, text) from public, anon;
grant execute on function public.student_update_profile(uuid, jsonb, text) to authenticated;

-- ---------- 3. every staff role is told the dates that concern it ----------
-- Published dates only. Who may open the calendar page and who may edit it stay as they are.
select pg_temp.patch135('public.academic_calendar_published()', $a$public.has_role('administrator', 'registrar', 'academic', 'exam_officer', 'tutor')$a$, $b$public.has_role('administrator', 'registrar', 'academic', 'exam_officer', 'tutor', 'finance', 'operations', 'hr', 'viewer')$b$);
notify pgrst, 'reload schema';
