-- 094 (V20.5): editable application questions.
--   * The protected answers (name, date of birth, gender, WhatsApp, state, address, photo, email) keep their
--     own columns, checks and rules. Only their label and help text can be changed.
--   * Administrators and registrars add their own questions, keep a draft, and publish it.
--   * Each published version is kept. An application stores the answers together with the wording that was
--     asked (applications.extra_answers), so later changes never alter an earlier application.
-- Nothing in save_application_form, validate_form or submit_application changes.

create table if not exists public.application_form_versions (
  id bigint generated always as identity primary key,
  status text not null check (status in ('draft', 'published', 'superseded')),
  definition jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text,
  published_at timestamptz,
  superseded_at timestamptz
);
create unique index if not exists application_form_one_draft on public.application_form_versions ((1)) where status = 'draft';
create unique index if not exists application_form_one_published on public.application_form_versions ((1)) where status = 'published';
alter table public.application_form_versions enable row level security;
revoke all on public.application_form_versions from public, anon, authenticated;
comment on table public.application_form_versions is 'Application question versions. Read and written only through the application_form_* functions.';

alter table public.applications add column if not exists extra_answers jsonb not null default '[]'::jsonb;
comment on column public.applications.extra_answers is 'Answers to the added questions, with the wording asked: [{id, label, type, value}].';

-- ---------- one clean, checked definition ----------
create or replace function public.application_form_clean(p jsonb)
returns jsonb language plpgsql immutable set search_path = public, pg_temp as $$
declare q jsonb; k text; core jsonb := '{}'::jsonb; out jsonb := '[]'::jsonb; ids text[] := '{}';
        v_label text; v_help text; v_type text; v_step text; opts jsonb; cats jsonb; codes jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 60000 then raise exception 'The application questions could not be read.'; end if;
  foreach k in array array['surname','firstName','otherNames','dob','gender','phone','state','address','photo','email'] loop
    v_label := left(trim(coalesce(p->'core'->k->>'label', '')), 80);
    v_help := left(trim(coalesce(p->'core'->k->>'help', '')), 240);
    if v_label <> '' or v_help <> '' then core := core || jsonb_build_object(k, jsonb_build_object('label', v_label, 'help', v_help)); end if;
  end loop;
  if jsonb_typeof(coalesce(p->'questions', '[]'::jsonb)) <> 'array' then raise exception 'The application questions could not be read.'; end if;
  if jsonb_array_length(coalesce(p->'questions', '[]'::jsonb)) > 20 then raise exception 'Keep to 20 questions or fewer.'; end if;
  for q in select value from jsonb_array_elements(coalesce(p->'questions', '[]'::jsonb)) loop
    v_label := left(trim(coalesce(q->>'label', '')), 160); v_help := left(trim(coalesce(q->>'help', '')), 240);
    v_type := coalesce(q->>'type', ''); v_step := coalesce(q->>'step', '');
    if v_label = '' then raise exception 'Write the question before saving.'; end if;
    if coalesce(q->>'id', '') !~ '^q_[a-z0-9]{6,20}$' or q->>'id' = any(ids) then raise exception 'The question "%" could not be saved. Remove it and add it again.', v_label; end if;
    if v_type not in ('short','long','one','many','yesno','number','date') then raise exception 'Choose an answer type for "%".', v_label; end if;
    if v_step not in ('about','contact','photo') then raise exception 'Choose where "%" is asked.', v_label; end if;
    if v_label ~* '\m(password|passcode|pin|cvv|otp|bvn|nin|card number|account number|passport number)\M' then
      raise exception 'Do not ask for passwords, bank details or identity numbers ("%").', v_label;
    end if;
    opts := '[]'::jsonb;
    if v_type in ('one','many') then
      select coalesce(jsonb_agg(o order by n), '[]'::jsonb) into opts from (
        select left(trim(value), 80) o, min(ordinality) n
        from jsonb_array_elements_text(case when jsonb_typeof(q->'options') = 'array' then q->'options' else '[]'::jsonb end) with ordinality
        where trim(value) <> '' group by 1) x;
      if jsonb_array_length(opts) not between 2 and 20 then raise exception 'Give "%" between 2 and 20 different choices.', v_label; end if;
    end if;
    select coalesce(jsonb_agg(distinct left(value, 80)), '[]'::jsonb) into cats
      from jsonb_array_elements_text(case when jsonb_typeof(q->'categories') = 'array' then q->'categories' else '[]'::jsonb end) where trim(value) <> '';
    select coalesce(jsonb_agg(distinct left(value, 80)), '[]'::jsonb) into codes
      from jsonb_array_elements_text(case when jsonb_typeof(q->'courses') = 'array' then q->'courses' else '[]'::jsonb end) where trim(value) <> '';
    ids := ids || (q->>'id');
    out := out || jsonb_build_array(jsonb_build_object('id', q->>'id', 'type', v_type, 'label', v_label, 'help', v_help, 'options', opts, 'step', v_step,
      'required', coalesce(q->'required' = 'true'::jsonb, false), 'on', coalesce(q->'on' <> 'false'::jsonb, true), 'categories', cats, 'courses', codes));
  end loop;
  return jsonb_build_object('core', core, 'questions', out);
end $$;
revoke all on function public.application_form_clean(jsonb) from public, anon, authenticated;

-- ---------- what applicants see ----------
create or replace function public.application_form_get()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('version', v.id, 'core', v.definition->'core',
    'questions', coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(v.definition->'questions') with ordinality where value->'on' = 'true'::jsonb), '[]'::jsonb))
  from public.application_form_versions v where v.status = 'published';
$$;
revoke all on function public.application_form_get() from public;
grant execute on function public.application_form_get() to anon, authenticated;

-- ---------- staff ----------
create or replace function public.application_form_editor()
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare who text;
begin
  if auth.uid() is null then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  if not (public.is_admin() or (public.has_role('registrar') and public.can_write('applications'))) then
    raise exception 'Only administrators and registrars can change the application questions.' using errcode = '42501';
  end if;
  select full_name into who from public.staff where id = auth.uid();
  return coalesce(who, 'Staff');
end $$;
revoke all on function public.application_form_editor() from public, anon, authenticated;

create or replace function public.application_form_admin()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare who text := public.application_form_editor();
begin
  return jsonb_build_object('versions', coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
    select id, status, definition, updated_at, updated_by_name, published_at from public.application_form_versions order by id desc limit 12) x), '[]'::jsonb));
end $$;
revoke all on function public.application_form_admin() from public, anon;
grant execute on function public.application_form_admin() to authenticated;

-- p_seen: when the editor loaded the draft (null: there was none), so two people cannot overwrite each other.
create or replace function public.application_form_save(p_definition jsonb, p_seen timestamptz default null, p_publish boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := public.application_form_editor(); clean jsonb := public.application_form_clean(p_definition);
        d public.application_form_versions%rowtype; n int;
begin
  perform pg_advisory_xact_lock(hashtext('application_form_versions'));
  select * into d from public.application_form_versions where status = 'draft';
  if d.id is not null and d.updated_at is distinct from p_seen then
    raise exception 'Someone else changed this draft (%). Reload the page to see their changes first.', coalesce(d.updated_by_name, 'Staff');
  end if;
  if d.id is null then
    insert into public.application_form_versions(status, definition, updated_at, updated_by, updated_by_name)
    values ('draft', clean, clock_timestamp(), auth.uid(), who) returning * into d;
  else
    update public.application_form_versions set definition = clean, updated_at = clock_timestamp(), updated_by = auth.uid(), updated_by_name = who
    where id = d.id returning * into d;
  end if;
  if p_publish then
    update public.application_form_versions set status = 'superseded', superseded_at = now() where status = 'published';
    update public.application_form_versions set status = 'published', published_at = now() where id = d.id returning * into d;
  end if;
  select count(*) into n from jsonb_array_elements(clean->'questions') where value->'on' = 'true'::jsonb;
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), who, case when p_publish then 'application_questions.published' else 'application_questions.draft_saved' end, d.id::text, n || ' added question(s) in use');
  return jsonb_build_object('id', d.id, 'status', d.status, 'definition', d.definition, 'updated_at', d.updated_at, 'updated_by_name', d.updated_by_name, 'published_at', d.published_at);
end $$;
revoke all on function public.application_form_save(jsonb, timestamptz, boolean) from public, anon;
grant execute on function public.application_form_save(jsonb, timestamptz, boolean) to authenticated;

create or replace function public.application_form_discard_draft()
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := public.application_form_editor(); n int;
begin
  delete from public.application_form_versions where status = 'draft'; get diagnostics n = row_count;
  if n > 0 then insert into public.audit_log(actor, actor_name, action, target, note) values (auth.uid(), who, 'application_questions.draft_discarded', 'draft', 'Unpublished changes removed'); end if;
  return n > 0;
end $$;
revoke all on function public.application_form_discard_draft() from public, anon;
grant execute on function public.application_form_discard_draft() to authenticated;

-- ---------- applicants' answers ----------
-- p_version is the version the applicant was shown. A version replaced within the last day is still accepted,
-- so publishing never blocks someone in the middle of an application.
create or replace function public.save_application_answers(p_app uuid, p_version bigint, p_courses text[], p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.applications%rowtype; v public.application_form_versions%rowtype; q jsonb; x jsonb; txt text; list jsonb; out jsonb := '[]'::jsonb; cats text[];
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into a from public.applications where id = p_app and user_id = auth.uid() for update;
  if not found then raise exception 'Application not found'; end if;
  if a.status not in ('draft', 'pending_payment', 'paid') then raise exception 'Your details can no longer be changed'; end if;
  select * into v from public.application_form_versions where id = p_version
    and (status = 'published' or (status = 'superseded' and superseded_at > now() - interval '1 day'));
  if not found then raise exception 'The application questions have changed. Refresh this page and continue; your details are kept.'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 40000 then raise exception 'Your answers could not be read. Please try again.'; end if;
  select coalesce(array_agg(distinct category), '{}') into cats from public.courses where code = any(coalesce(p_courses, '{}'));

  for q in select value from jsonb_array_elements(v.definition->'questions') with ordinality where value->'on' = 'true'::jsonb order by ordinality loop
    -- Asked of everyone, or of those who chose one of its categories or courses.
    if jsonb_array_length(q->'categories') + jsonb_array_length(q->'courses') > 0
       and not (q->'categories' ?| cats) and not (q->'courses' ?| coalesce(p_courses, '{}')) then continue; end if;
    x := p_answers->(q->>'id'); list := '[]'::jsonb; txt := '';
    if q->>'type' = 'many' then
      if jsonb_typeof(x) = 'array' then
        select coalesce(jsonb_agg(o.value order by o.ordinality), '[]'::jsonb) into list
        from jsonb_array_elements(q->'options') with ordinality o where x @> jsonb_build_array(o.value);
      end if;
      if jsonb_array_length(list) = 0 then
        if q->'required' = 'true'::jsonb then raise exception 'Please answer: %', q->>'label'; end if;
        continue;
      end if;
      x := list;
    else
      if jsonb_typeof(x) in ('string', 'number') then txt := trim(x #>> '{}'); end if;
      if txt = '' then
        if q->'required' = 'true'::jsonb then raise exception 'Please answer: %', q->>'label'; end if;
        continue;
      end if;
      if q->>'type' = 'one' and not (q->'options' ? txt) then raise exception 'Choose one of the answers for: %', q->>'label'; end if;
      if q->>'type' = 'yesno' and txt not in ('Yes', 'No') then raise exception 'Choose Yes or No for: %', q->>'label'; end if;
      if q->>'type' = 'number' and txt !~ '^-?\d{1,12}(\.\d{1,4})?$' then raise exception 'Enter a number for: %', q->>'label'; end if;
      if q->>'type' = 'date' then
        begin
          if txt !~ '^\d{4}-\d{2}-\d{2}$' or to_char(txt::date, 'YYYY-MM-DD') <> txt then raise exception 'bad date'; end if;
        exception when others then raise exception 'Enter a valid date for: %', q->>'label'; end;
      end if;
      x := to_jsonb(left(txt, case when q->>'type' = 'long' then 2000 else 200 end));
    end if;
    out := out || jsonb_build_array(jsonb_build_object('id', q->>'id', 'label', q->>'label', 'type', q->>'type', 'value', x));
  end loop;
  update public.applications set extra_answers = out where id = p_app;
  return out;
end $$;
revoke all on function public.save_application_answers(uuid, bigint, text[], jsonb) from public, anon;
grant execute on function public.save_application_answers(uuid, bigint, text[], jsonb) to authenticated;
