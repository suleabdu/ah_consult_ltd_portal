-- V20.37: students keep their own contact details up to date, and ask the office to correct their name, date of birth, gender or photo.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;

-- ---------- 1. records ----------
create table public.profile_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,
  kind text not null check (kind in ('contact', 'identity')),
  status text not null check (status in ('saved', 'pending', 'approved', 'rejected', 'cancelled')),
  changes jsonb not null default '{}' check (jsonb_typeof(changes) = 'object'), -- {"surname": ["old", "new"]}
  reason text check (length(reason) <= 500),
  proof_path text, photo_path text, old_photo_path text,
  reissue boolean, note text check (length(note) <= 500),
  decided_by uuid references auth.users(id) on delete set null, decided_by_name text, decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'contact') = (status = 'saved')));
create unique index profile_changes_one_pending on public.profile_changes(user_id) where status = 'pending';
create index profile_changes_user_idx on public.profile_changes(user_id, created_at desc);
create index profile_changes_status_idx on public.profile_changes(status, created_at desc);
create index profile_changes_application_idx on public.profile_changes(application_id);
create table public.profile_change_switch (id boolean primary key default true check (id), open boolean not null default true, updated_at timestamptz not null default now(), updated_by uuid);
insert into public.profile_change_switch(id) values (true);
-- Read and written only through the functions below.
alter table public.profile_changes enable row level security;
alter table public.profile_change_switch enable row level security;
revoke all on public.profile_changes, public.profile_change_switch from public, anon, authenticated;
grant select, insert, update, delete on public.profile_changes, public.profile_change_switch to service_role;

-- ---------- 2. who may decide ----------
do $$ declare c text;
begin
  select pg_get_constraintdef(oid) into c from pg_constraint where conrelid = 'public.role_action_restrictions'::regclass and conname = 'role_action_restrictions_action_check';
  if c not like '%''results.upload''::text%' then raise exception 'unexpected action list'; end if;
  if c not like '%applications.profile_changes%' then
    alter table public.role_action_restrictions drop constraint role_action_restrictions_action_check;
    execute 'alter table public.role_action_restrictions add constraint role_action_restrictions_action_check ' || replace(c, '''results.upload''::text', '''applications.profile_changes''::text, ''results.upload''::text');
  end if;
  perform pg_temp.patch('public.admin_set_role_action_restrictions(text,text[])', $a$'results.upload',$a$, $b$'applications.profile_changes','results.upload',$b$);
  select pg_get_constraintdef(oid) into c from pg_constraint where conrelid = 'public.role_dashboard_hidden_tabs'::regclass and conname = 'role_dashboard_hidden_tabs_tab_check';
  if c not like '%''admin.deferments''::text%' then raise exception 'unexpected tab list'; end if;
  if c not like '%admin.profileChanges%' then
    alter table public.role_dashboard_hidden_tabs drop constraint role_dashboard_hidden_tabs_tab_check;
    execute 'alter table public.role_dashboard_hidden_tabs add constraint role_dashboard_hidden_tabs_tab_check ' || replace(c, '''admin.deferments''::text', '''admin.deferments''::text, ''admin.profileChanges''::text');
  end if;
  perform pg_temp.patch('public.admin_set_role_hidden_tabs(text,text[])', $a$'admin.deferments',$a$, $b$'admin.deferments','admin.profileChanges',$b$);
end $$;
-- The registrar decides from the start. Any other role waits until an administrator switches it on.
insert into public.role_action_restrictions(role, action) select role, 'applications.profile_changes' from public.role_permissions where module = 'applications' and level = 'write' and role not in ('registrar', 'administrator') on conflict do nothing;

create function public.profile_changes_can() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.can_write('applications') and public.action_allowed('applications.profile_changes'), false) $$;

-- ---------- 3. files: a new photo waits beside the old one; the proof has its own private place ----------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('profile-proofs', 'profile-proofs', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create function public.profile_changes_file_ok(p_bucket text, p_name text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and split_part(p_name, '/', 1) = auth.uid()::text and (select open from public.profile_change_switch)
    and not exists (select 1 from public.staff where id = auth.uid() and status = 'approved')
    and exists (select 1 from public.applications a where a.user_id = auth.uid() and a.admission_decision = 'approved' and (p_bucket = 'profile-proofs' or a.id::text = split_part(p_name, '/', 2)))
    and case p_bucket when 'passports' then p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/change-[0-9]{10,16}\.jpg$' when 'profile-proofs' then p_name ~ '^[0-9a-f-]{36}/proof-[0-9]{10,16}\.(jpg|png|pdf)$' else false end
    and (select count(*) from storage.objects o where o.bucket_id = p_bucket and o.name like auth.uid() || '/%') < 20 $$;
-- A proof can be removed once it is not needed: by the student while no request uses it, or by the office after the decision.
create function public.profile_proof_removable(p_name text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and not exists (select 1 from public.profile_changes where proof_path = p_name and status = 'pending')
    and (split_part(p_name, '/', 1) = auth.uid()::text or public.profile_changes_can()) $$;
drop policy if exists pp_change on storage.objects;
drop policy if exists proof_write on storage.objects;
drop policy if exists proof_read on storage.objects;
drop policy if exists proof_remove on storage.objects;
create policy pp_change on storage.objects for insert to authenticated with check (bucket_id = 'passports' and public.profile_changes_file_ok(bucket_id, name));
create policy proof_write on storage.objects for insert to authenticated with check (bucket_id = 'profile-proofs' and public.profile_changes_file_ok(bucket_id, name));
create policy proof_read on storage.objects for select to authenticated using (bucket_id = 'profile-proofs' and (split_part(name, '/', 1) = auth.uid()::text or public.profile_changes_can()));
create policy proof_remove on storage.objects for delete to authenticated using (bucket_id = 'profile-proofs' and public.profile_proof_removable(name));

alter table public.file_cleanup_queue drop constraint if exists file_cleanup_queue_bucket_check;
alter table public.file_cleanup_queue add constraint file_cleanup_queue_bucket_check check (bucket in ('passports', 'issued-documents', 'profile-proofs'));
-- Whatever ends a request, its proof (and a photo that was not accepted) goes on the list of files to remove.
create function public.profile_changes_files() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' or (old.status = 'pending' and new.status <> 'pending') then
    if old.proof_path is not null then insert into public.file_cleanup_queue(bucket, path) values ('profile-proofs', old.proof_path) on conflict do nothing; end if;
    if old.photo_path is not null and (tg_op = 'DELETE' or new.status <> 'approved') and not exists (select 1 from public.applications where passport_path = old.photo_path) then insert into public.file_cleanup_queue(bucket, path) values ('passports', old.photo_path) on conflict do nothing; end if;
  end if;
  return null;
end $$;
create trigger profile_changes_files after update of status or delete on public.profile_changes for each row execute function public.profile_changes_files();
revoke all on function public.profile_changes_files() from public, anon, authenticated;

-- The age rule looks at a date of birth when it is given or changed, not each time another detail is saved.
create or replace function public.reject_ineligible_applicant_dob() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
 if tg_op = 'UPDATE' and new.form_data->>'dob' is not distinct from old.form_data->>'dob' then return new; end if;
 if new.form_data ? 'dob' and not public.eligible_applicant_dob(new.form_data->>'dob') then
  raise exception 'Applicant must be at least 16 years old with a valid date of birth';
 end if;
 return new;
end $$;

-- ---------- 4. the student ----------
create function public.my_profile_changes() returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('open', (select open from public.profile_change_switch), 'whatsapp', (select whatsapp_e164 from public.profiles where id = auth.uid()),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'changes', changes, 'photo', photo_path is not null, 'reason', reason, 'note', note, 'reissue', reissue, 'created_at', created_at, 'decided_at', decided_at) order by created_at desc)
      from (select * from public.profile_changes where user_id = auth.uid() and kind = 'identity' order by created_at desc limit 5) x), '[]')) $$;

create function public.student_save_contact(p_application uuid, p_details jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; p public.profiles%rowtype; f jsonb := '{}'; ch jsonb := '{}'; k text; v text; was text; wa text;
begin
  select * into a from public.applications where id = p_application and user_id = auth.uid() and admission_decision = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'Only an admitted student can change these details.'; end if;
  if not (select open from public.profile_change_switch) then raise exception using errcode = '42501', message = 'Changes are closed for now. Please contact the training office.'; end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' then raise exception using errcode = '22023', message = 'The details were not received. Please try again.'; end if;
  if not public.check_rate_limit('contact:' || auth.uid(), 20, 86400) then raise exception using errcode = '54000', message = 'You have changed your details many times today. Try again tomorrow.'; end if;
  select * into p from public.profiles where id = auth.uid() for update;
  foreach k in array array['phone', 'whatsapp', 'address', 'state', 'education', 'occupation'] loop
    if not p_details ? k then continue; end if;
    v := btrim(regexp_replace(coalesce(p_details->>k, ''), '\s+', ' ', 'g'));
    was := case k when 'whatsapp' then p.whatsapp_e164 when 'phone' then coalesce(a.form_data->>'phone', p.phone) else a.form_data->>k end;
    if v = coalesce(was, '') then continue; end if;
    if k = 'phone' or (k = 'whatsapp' and v <> '') then
      wa := public.ahct_normalize_whatsapp_phone(v); if wa is null then raise exception using errcode = '22023', message = case k when 'phone' then 'Enter a valid Nigerian phone number.' else 'Enter a valid Nigerian WhatsApp number.' end; end if;
      v := wa; if v = coalesce(public.ahct_normalize_whatsapp_phone(coalesce(was, '')), '') then continue; end if;
    elsif k = 'address' and length(v) not between 3 and 250 then raise exception using errcode = '22023', message = 'Enter your home address, up to 250 characters.';
    elsif k = 'state' and length(v) not between 2 and 40 then raise exception using errcode = '22023', message = 'Select your state.';
    elsif k = 'education' and v not in ('', 'Primary', 'Secondary', 'Bachelor Degree', 'Masters Degree', 'Ph.D Holder') then raise exception using errcode = '22023', message = 'Select a valid education level.';
    elsif k = 'occupation' and v not in ('', 'Civil Servant', 'Private Worker', 'Student') then raise exception using errcode = '22023', message = 'Select a valid occupation.'; end if;
    ch := ch || jsonb_build_object(k, jsonb_build_array(coalesce(was, ''), v));
    if k <> 'whatsapp' then f := f || jsonb_build_object(k, v); end if;
  end loop;
  if ch = '{}' then return ch; end if;
  if f <> '{}' then update public.applications set form_data = coalesce(form_data, '{}') || f where user_id = auth.uid() and status in ('submitted', 'under_review', 'approved'); end if;
  update public.profiles set phone = coalesce(f->>'phone', phone), whatsapp_e164 = case when ch ? 'whatsapp' then nullif(ch->'whatsapp'->>1, '') else whatsapp_e164 end where id = auth.uid();
  insert into public.profile_changes(user_id, application_id, kind, status, changes) values (auth.uid(), a.id, 'contact', 'saved', ch);
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'profile_contact_changed', coalesce(a.student_id, a.id::text), 'Changed: ' || (select string_agg(x, ', ') from jsonb_object_keys(ch) x));
  return ch;
end $$;

create function public.student_ask_profile_change(p_application uuid, p_changes jsonb, p_reason text, p_proof text default null, p_photo text default null) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; ch jsonb := '{}'; k text; v text; was text; why text := btrim(coalesce(p_reason, '')); new_id uuid;
begin
  select * into a from public.applications where id = p_application and user_id = auth.uid() and admission_decision = 'approved' for update;
  if not found then raise exception using errcode = '42501', message = 'Only an admitted student can ask for this change.'; end if;
  if not (select open from public.profile_change_switch) then raise exception using errcode = '42501', message = 'Changes are closed for now. Please contact the training office.'; end if;
  if exists (select 1 from public.profile_changes where user_id = auth.uid() and status = 'pending') then raise exception using errcode = '22023', message = 'You already have a request waiting. Withdraw it first to send a new one.'; end if;
  if not public.check_rate_limit('profilechange:' || auth.uid(), 10, 86400) then raise exception using errcode = '54000', message = 'You have sent several requests today. Try again tomorrow.'; end if;
  if length(why) not between 10 and 500 then raise exception using errcode = '22023', message = 'Tell us why, in 10 to 500 characters.'; end if;
  foreach k in array array['firstName', 'otherNames', 'surname', 'dob', 'gender'] loop
    if not coalesce(p_changes, '{}') ? k then continue; end if;
    v := btrim(regexp_replace(coalesce(p_changes->>k, ''), '\s+', ' ', 'g')); was := coalesce(a.form_data->>k, '');
    if v = was then continue; end if;
    if k in ('firstName', 'surname', 'otherNames') and (length(v) > 80 or v ~ '[<>0-9@{}\\/|]' or (k <> 'otherNames' and length(v) < 2)) then raise exception using errcode = '22023', message = 'Enter the name in letters, as it is on your ID.';
    elsif k = 'dob' and not public.eligible_applicant_dob(v) then raise exception using errcode = '22023', message = 'Enter a valid date of birth. Students must be at least 16 years old.';
    elsif k = 'gender' and v not in ('Male', 'Female') then raise exception using errcode = '22023', message = 'Select your gender.'; end if;
    ch := ch || jsonb_build_object(k, jsonb_build_array(was, v));
  end loop;
  if ch = '{}' and p_photo is null then raise exception using errcode = '22023', message = 'Nothing has changed yet. Change a detail or choose a new photo.'; end if;
  if ch <> '{}' and p_proof is null then raise exception using errcode = '22023', message = 'Add a proof, such as your ID card or a certificate.'; end if;
  if p_photo is not null and (p_photo not like auth.uid() || '/' || a.id || '/change-%' or not exists (select 1 from storage.objects where bucket_id = 'passports' and name = p_photo)) then raise exception using errcode = '22023', message = 'The photo was not received. Please try again.'; end if;
  if p_proof is not null and (p_proof not like auth.uid() || '/proof-%' or not exists (select 1 from storage.objects where bucket_id = 'profile-proofs' and name = p_proof)) then raise exception using errcode = '22023', message = 'The proof was not received. Please try again.'; end if;
  if exists (select 1 from public.profile_changes where p_photo = photo_path or p_proof = proof_path) then raise exception using errcode = '22023', message = 'Choose the file again.'; end if;
  insert into public.profile_changes(user_id, application_id, kind, status, changes, reason, proof_path, photo_path, old_photo_path) values (auth.uid(), a.id, 'identity', 'pending', ch, why, p_proof, p_photo, case when p_photo is not null then a.passport_path end) returning id into new_id;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'profile_change_asked', coalesce(a.student_id, a.id::text), 'Asked to change: ' || concat_ws(', ', (select string_agg(x, ', ') from jsonb_object_keys(ch) x), case when p_photo is not null then 'photo' end));
  return new_id;
end $$;

create function public.student_withdraw_profile_change(p_id uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.profile_changes%rowtype;
begin
  update public.profile_changes set status = 'cancelled', decided_at = now() where id = p_id and user_id = auth.uid() and status = 'pending' returning * into r;
  if not found then raise exception using errcode = '22023', message = 'This request has already been answered.'; end if;
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), 'Student', 'profile_change_withdrawn', (select coalesce(student_id, id::text) from public.applications where id = r.application_id), null);
  return r.proof_path;
end $$;

-- ---------- 5. the office ----------
create function public.admin_profile_changes() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.profile_changes_can() then raise exception using errcode = '42501', message = 'Your role cannot open profile changes.'; end if;
  return jsonb_build_object('open', (select open from public.profile_change_switch), 'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'application_id', c.application_id, 'kind', c.kind, 'status', c.status, 'student_id', a.student_id,
      'name', coalesce(nullif(btrim(p.full_name), ''), p.email), 'changes', c.changes, 'reason', c.reason, 'proof', case when c.status = 'pending' then c.proof_path end, 'photo', case when c.status = 'pending' then c.photo_path end, 'has_photo', c.photo_path is not null,
      'photo_now', case when c.status = 'pending' then a.passport_path end, 'documents', case when c.status = 'pending' then (select count(*) from public.student_documents d where d.user_id = c.user_id and d.metadata ? 'pdf_path') end,
      'reissue', c.reissue, 'note', c.note, 'decided_by', c.decided_by_name, 'decided_at', c.decided_at, 'created_at', c.created_at) order by (c.status = 'pending') desc, c.created_at desc)
    from (select * from public.profile_changes where status = 'pending' union all (select * from public.profile_changes where status in ('approved', 'rejected') order by created_at desc limit 100) union all (select * from public.profile_changes where status = 'saved' order by created_at desc limit 100)) c
    join public.applications a on a.id = c.application_id join public.profiles p on p.id = c.user_id), '[]'));
end $$;

-- How many requests wait. Empty for a role that may not decide, so the page stays out of its menu.
create function public.profile_changes_waiting() returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.profile_changes_can() then (select count(*)::int from public.profile_changes where status = 'pending') end $$;

create function public.admin_profile_changes_switch(p_open boolean) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Only an administrator can switch this on or off.'; end if;
  if p_open is null then raise exception using errcode = '22023', message = 'Choose on or off.'; end if;
  update public.profile_change_switch set open = p_open, updated_at = now(), updated_by = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), 'profile_changes_switch', 'Student profiles', case when p_open then 'Students can change their details' else 'Students cannot change their details' end);
  return p_open;
end $$;

create function public.admin_decide_profile_change(p_id uuid, p_approve boolean, p_note text default null, p_reissue boolean default false) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.profile_changes%rowtype; a public.applications%rowtype; f jsonb := '{}'; k text; why text := nullif(btrim(coalesce(p_note, '')), ''); was_name text; was_verify text; new_name text; renamed boolean; n int := 0; m int;
begin
  if not public.profile_changes_can() then raise exception using errcode = '42501', message = 'Your role cannot decide profile changes.'; end if;
  if p_approve is null then raise exception using errcode = '22023', message = 'Choose approve or refuse.'; end if;
  select * into c from public.profile_changes where id = p_id and kind = 'identity' for update;
  if not found or c.status <> 'pending' then raise exception using errcode = '22023', message = 'This request has already been answered or withdrawn. Refresh the page.'; end if;
  if c.user_id = auth.uid() then raise exception using errcode = '42501', message = 'Someone else must decide on your own details.'; end if;
  if length(why) > 500 then raise exception using errcode = '22023', message = 'Keep the note within 500 characters.'; end if;
  if not p_approve and coalesce(length(why), 0) < 5 then raise exception using errcode = '22023', message = 'Tell the student why, in a few words.'; end if;
  select * into a from public.applications where id = c.application_id for update;
  a.form_data := coalesce(a.form_data, '{}');
  if p_approve then
    if a.admission_decision <> 'approved' then raise exception using errcode = '22023', message = 'This person is no longer an admitted student.'; end if;
    select full_name into was_name from public.profiles where id = c.user_id for update;
    was_verify := nullif(btrim(coalesce(a.form_data->>'surname', '') || ' ' || coalesce(a.form_data->>'firstName', '')), '');
    for k in select jsonb_object_keys(c.changes) loop f := f || jsonb_build_object(k, c.changes->k->>1); end loop;
    renamed := f ?| array['firstName', 'otherNames', 'surname'];
    new_name := btrim(regexp_replace(concat_ws(' ', (a.form_data || f)->>'firstName', (a.form_data || f)->>'otherNames', (a.form_data || f)->>'surname'), '\s+', ' ', 'g'));
    was_name := coalesce(nullif(btrim(was_name), ''), btrim(regexp_replace(concat_ws(' ', a.form_data->>'firstName', a.form_data->>'otherNames', a.form_data->>'surname'), '\s+', ' ', 'g')));
    if coalesce(p_reissue, false) then
      -- The PDF first issued, its fingerprint and its date stay as they are. The next copy is drawn with the new details.
      update public.student_documents d set metadata = (d.metadata - 'held') || jsonb_build_object('details_revision', coalesce((d.metadata->>'details_revision')::int, 0) + 1, 'details_changed_at', now())
        || case when jsonb_typeof(d.metadata->'facts') = 'object' then jsonb_build_object('facts', d.metadata->'facts' || jsonb_build_object('name', case when renamed then new_name else coalesce(was_name, new_name) end,
             'form', coalesce(d.metadata->'facts'->'form', '{}') || jsonb_build_object('dob', (a.form_data || f)->'dob', 'gender', (a.form_data || f)->'gender'))) else '{}' end
        where d.user_id = c.user_id and d.metadata ? 'pdf_path';
      get diagnostics n = row_count;
    else
      -- What was printed is written down with each document, so that it keeps saying the same.
      update public.student_documents d set metadata = d.metadata || jsonb_build_object('held', jsonb_strip_nulls(jsonb_build_object('name', was_name, 'verify', was_verify, 'dob', a.form_data->>'dob', 'gender', a.form_data->>'gender', 'photo', a.passport_path)))
        where d.user_id = c.user_id and d.metadata ? 'pdf_path' and not d.metadata ? 'held';
    end if;
    if f <> '{}' then update public.applications set form_data = coalesce(form_data, '{}') || f where user_id = c.user_id and status in ('submitted', 'under_review', 'approved'); end if;
    if c.photo_path is not null then update public.applications set passport_path = c.photo_path, photo_change_until = null where id = a.id; end if;
    if renamed then
      update public.profiles set full_name = new_name where id = c.user_id;
      update public.portal_exam_candidates set full_name = new_name where user_id = c.user_id or application_id = a.id;
    end if;
  end if;
  update public.profile_changes set status = case when p_approve then 'approved' else 'rejected' end, note = why, reissue = case when p_approve then coalesce(p_reissue, false) end, decided_by = auth.uid(), decided_by_name = public.staff_name_or(), decided_at = now() where id = c.id;
  insert into public.student_notifications(user_id, title, message, kind, action_url) values (c.user_id, case when p_approve then 'Your details have been updated' else 'Your change request was not accepted' end,
    case when p_approve then 'The office approved your request.' || case when n > 0 then ' Your documents now carry the new details.' else '' end else 'Reason: ' || why end, case when p_approve then 'success' else 'warning' end, 'portal#profile');
  insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), public.staff_name_or(), case when p_approve then 'profile_change_approved' else 'profile_change_refused' end, coalesce(a.student_id, a.id::text),
    concat_ws('; ', 'Details: ' || concat_ws(', ', (select string_agg(x, ', ') from jsonb_object_keys(c.changes) x), case when c.photo_path is not null then 'photo' end), case when n > 0 then n || ' document(s) issued again' end, why));
  return jsonb_build_object('proof', c.proof_path, 'documents', n);
end $$;

do $$ declare f text; begin
  foreach f in array array['profile_changes_can()', 'profile_changes_waiting()', 'profile_changes_file_ok(text,text)', 'profile_proof_removable(text)', 'my_profile_changes()', 'student_save_contact(uuid,jsonb)', 'student_ask_profile_change(uuid,jsonb,text,text,text)', 'student_withdraw_profile_change(uuid)',
    'admin_profile_changes()', 'admin_profile_changes_switch(boolean)', 'admin_decide_profile_change(uuid,boolean,text,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- 6. the document checker, the student's own copy of the records, and the staff home page ----------
-- A document that keeps the earlier name is confirmed with the name printed on it.
select pg_temp.patch('public.verify_document_code(text)', 'nm := public.short_name(coalesce(nullif(btrim(', $b$nm := public.short_name(coalesce(nullif(d.metadata->'held'->>'verify', ''), nullif(btrim($b$);
select pg_temp.patch('public.my_data_export()', $a$    'deferral_requests', coalesce($a$, $b$    'profile_changes', coalesce((select jsonb_agg(jsonb_build_object('asked', created_at, 'changes', changes, 'new_photo', photo_path is not null, 'reason', reason, 'status', status, 'reply', note) order by created_at) from public.profile_changes where user_id = me), '[]'::jsonb),
    'deferral_requests', coalesce($b$);
