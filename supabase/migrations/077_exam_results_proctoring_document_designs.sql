-- V19.1: Exam Portal results publishing and public result slips, exam
-- proctoring (camera/microphone checks, live warnings, automatic submission),
-- and super-administrator document design selection.
-- Additive: no existing data is removed. Archived PDFs remain immutable.

-- ---------------------------------------------------------------------------
-- 1. Exam settings and attempt evidence
-- ---------------------------------------------------------------------------
alter table public.portal_exams
  add column if not exists proctoring_enabled boolean not null default true,
  add column if not exists require_camera boolean not null default true,
  add column if not exists max_warnings integer not null default 2,
  add column if not exists results_published_at timestamptz,
  add column if not exists results_published_by uuid references auth.users(id) on delete set null;
do $$ begin
  alter table public.portal_exams add constraint portal_exams_max_warnings check (max_warnings between 0 and 10);
exception when duplicate_object then null; end $$;

alter table public.portal_exam_attempts
  add column if not exists proctor_warnings integer not null default 0,
  add column if not exists proctor_events jsonb not null default '[]'::jsonb,
  add column if not exists device_check jsonb,
  add column if not exists auto_submit_reason text;
do $$ begin
  alter table public.portal_exam_attempts add constraint portal_exam_attempts_events_array check (jsonb_typeof(proctor_events) = 'array');
exception when duplicate_object then null; end $$;

-- Results publication is a deliberate action through portal_exam_publish_results.
create or replace function public.portal_exam_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_by_name := coalesce((select full_name from public.staff where id = new.created_by), new.created_by_name);
    new.status := 'draft'; new.published_at := null; new.results_published_at := null; new.results_published_by := null;
  else
    new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
    if new.status is distinct from old.status and coalesce(current_setting('ahct.portal_exam_status', true), '') <> 'on' then
      new.status := old.status; new.published_at := old.published_at;
    end if;
    if (new.results_published_at is distinct from old.results_published_at or new.results_published_by is distinct from old.results_published_by)
       and coalesce(current_setting('ahct.portal_exam_results', true), '') <> 'on' then
      new.results_published_at := old.results_published_at; new.results_published_by := old.results_published_by;
    end if;
    if exists (select 1 from public.portal_exam_attempts a where a.exam_id = old.id) and
       (new.duration_minutes is distinct from old.duration_minutes or new.shuffle_questions is distinct from old.shuffle_questions
        or new.proctoring_enabled is distinct from old.proctoring_enabled or new.require_camera is distinct from old.require_camera
        or new.max_warnings is distinct from old.max_warnings) then
      raise exception 'The time allowed and exam supervision rules cannot change after candidates have started this exam.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Publishing results (tutor who set the exam, Academic Coordinator, admin)
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_publish_results(p_exam uuid, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.portal_exams%rowtype; unmarked integer; who text;
begin
  select * into e from public.portal_exams where id = p_exam for update;
  if not found or not public.portal_exam_can_manage(p_exam) then raise exception 'Exam not found or not yours to manage.'; end if;
  if coalesce(p_publish, false) then
    if not exists (select 1 from public.portal_exam_attempts where exam_id = p_exam and status = 'graded' and not needs_marking) then
      raise exception 'Mark at least one submission before publishing results.';
    end if;
  end if;
  perform set_config('ahct.portal_exam_results', 'on', true);
  update public.portal_exams set results_published_at = case when p_publish then now() end,
    results_published_by = case when p_publish then auth.uid() end where id = p_exam;
  perform set_config('ahct.portal_exam_results', 'off', true);
  select count(*) into unmarked from public.portal_exam_attempts where exam_id = p_exam and status <> 'in_progress' and (status <> 'graded' or needs_marking);
  select full_name into who from public.staff where id = auth.uid();
  insert into public.audit_log(actor, actor_name, action, target, note)
  values (auth.uid(), coalesce(who, 'Staff'), case when p_publish then 'portal_exam_results_published' else 'portal_exam_results_withdrawn' end,
          p_exam::text, e.title || case when p_publish and unmarked > 0 then ' (' || unmarked || ' still being marked)' else '' end);
  return jsonb_build_object('results_published_at', case when p_publish then now() end, 'unmarked', unmarked);
end $$;
revoke all on function public.portal_exam_publish_results(uuid, boolean) from public, anon;
grant execute on function public.portal_exam_publish_results(uuid, boolean) to authenticated;

-- Marked scores reach candidates only after results are published.
create or replace function public.portal_exam_candidate_exams(p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb; who text;
begin
  select c.full_name into who from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
  where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) and e.status in ('published','closed') limit 1;
  if who is null then return null; end if;
  select coalesce(jsonb_agg(x order by x.opens_at nulls first, x.title), '[]'::jsonb) into out from (
    select e.id, e.title, e.course_code, co.name course_name, e.instructions, e.requirements, e.duration_minutes, e.opens_at, e.closes_at,
      e.status, e.document_required, e.document_instructions, e.allowed_file_types, e.max_file_mb,
      e.proctoring_enabled, e.require_camera, e.max_warnings,
      (select count(*) from public.portal_exam_questions q where q.exam_id = e.id) question_count,
      (select coalesce(sum(marks), 0) from public.portal_exam_questions q where q.exam_id = e.id) total_marks,
      a.status attempt_status, a.submitted_at, a.deadline_at,
      case when e.show_score_on_submit and a.status in ('submitted','graded') and not a.needs_marking then a.final_score end score,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then a.final_score end graded_score,
      case when e.results_published_at is not null and a.status = 'graded' then a.feedback end feedback,
      (e.results_published_at is not null and a.status = 'graded' and not a.needs_marking) result_ready
    from public.portal_exam_candidates c
    join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.courses co on co.code = e.course_code
    left join public.portal_exam_attempts a on a.candidate_id = c.id
    where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref))
  ) x;
  return jsonb_build_object('name', who, 'exams', out, 'server_now', now());
end $$;

-- Public result check: status of every exam for this email + ID, and the slip
-- details only for published, fully marked results. No answers or keys.
create or replace function public.portal_exam_results(p_email text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare who text; ref text; out jsonb;
begin
  select c.full_name, c.candidate_ref into who, ref from public.portal_exam_candidates c join public.portal_exams e on e.id = c.exam_id
  where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref)) and e.status in ('published','closed') limit 1;
  if who is null then return null; end if;
  select coalesce(jsonb_agg(x order by x.submitted_at desc nulls last, x.title), '[]'::jsonb) into out from (
    select e.id, e.title, e.course_code, co.name course_name, a.submitted_at, a.auto_submitted,
      case
        when a.id is null then 'not_started'
        when a.status = 'in_progress' then 'in_progress'
        when e.results_published_at is null or a.status <> 'graded' or a.needs_marking then 'being_marked'
        else 'published' end state,
      case when e.results_published_at is not null and a.status = 'graded' and not a.needs_marking then jsonb_build_object(
        'score', a.final_score, 'max_score', a.max_score,
        'percent', case when coalesce(a.max_score, 0) > 0 then round(a.final_score * 100 / a.max_score, 1) end,
        'pass_mark', e.pass_mark,
        'passed', case when e.pass_mark is null then null else a.final_score >= e.pass_mark end,
        'feedback', a.feedback, 'marked_by', a.graded_by_name, 'graded_at', a.graded_at,
        'published_at', e.results_published_at,
        'slip_ref', 'AHX-' || upper(left(replace(a.id::text, '-', ''), 10)),
        'sections', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'questions', s.n, 'marks', s.available, 'score', s.scored) order by s.kind)
          from (select q.kind, count(*) n, sum(q.marks) available,
                  sum(coalesce((a.manual_scores ->> q.id::text)::numeric, (a.auto_scores ->> q.id::text)::numeric, 0)) scored
                from public.portal_exam_questions q where q.exam_id = e.id group by q.kind) s)
      ) end result
    from public.portal_exam_candidates c
    join public.portal_exams e on e.id = c.exam_id and e.status in ('published','closed')
    left join public.courses co on co.code = e.course_code
    left join public.portal_exam_attempts a on a.candidate_id = c.id
    where c.email = lower(trim(p_email)) and lower(c.candidate_ref) = lower(trim(p_ref))
  ) x;
  return jsonb_build_object('name', who, 'candidate_ref', ref, 'exams', out, 'server_now', now());
end $$;

-- ---------------------------------------------------------------------------
-- 3. Proctoring events (service role only, from the exam-portal function)
-- ---------------------------------------------------------------------------
create or replace function public.portal_exam_paper(p_attempt uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'attempt_id', a.id, 'status', a.status, 'started_at', a.started_at, 'deadline_at', a.deadline_at, 'server_now', now(),
    'answers', a.answers, 'document_name', a.document_name, 'document_size', a.document_size, 'candidate_name', c.full_name,
    'warnings', a.proctor_warnings,
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'course_code', e.course_code, 'instructions', e.instructions,
      'requirements', e.requirements, 'duration_minutes', e.duration_minutes, 'document_required', e.document_required,
      'document_instructions', e.document_instructions, 'allowed_file_types', e.allowed_file_types, 'max_file_mb', e.max_file_mb,
      'proctoring_enabled', e.proctoring_enabled, 'require_camera', e.require_camera, 'max_warnings', e.max_warnings),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'options', q.options, 'marks', q.marks) order by o.ord)
      from jsonb_array_elements_text(a.question_order) with ordinality o(qid, ord) join public.portal_exam_questions q on q.id::text = o.qid), '[]'::jsonb))
  from public.portal_exam_attempts a join public.portal_exams e on e.id = a.exam_id join public.portal_exam_candidates c on c.id = a.candidate_id
  where a.id = p_attempt
$$;

create or replace function public.portal_exam_proctor(p_session_hash text, p_kind text, p_detail jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.portal_exam_attempts%rowtype; e public.portal_exams%rowtype; warn integer; done jsonb; label text;
  kinds constant text[] := array['tab_hidden','window_blur','fullscreen_exit','face_missing','multiple_faces','looking_away','talking','noise','camera_off','copy_paste'];
begin
  select * into a from public.portal_exam_attempts where session_hash = p_session_hash for update;
  if not found or a.status <> 'in_progress' then raise exception 'SESSION_ENDED'; end if;
  select * into e from public.portal_exams where id = a.exam_id;
  if p_kind = 'device_check' then
    update public.portal_exam_attempts set device_check = case when jsonb_typeof(p_detail) = 'object' and length(p_detail::text) <= 2000 then p_detail else '{}'::jsonb end where id = a.id;
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false);
  end if;
  if not (p_kind = any(kinds)) then raise exception 'invalid event'; end if;
  if not e.proctoring_enabled then
    return jsonb_build_object('warnings', a.proctor_warnings, 'max_warnings', e.max_warnings, 'submitted', false);
  end if;
  warn := a.proctor_warnings + 1;
  label := case p_kind
    when 'tab_hidden' then 'Left the exam tab' when 'window_blur' then 'Switched to another window'
    when 'fullscreen_exit' then 'Left full screen' when 'face_missing' then 'Face not visible'
    when 'multiple_faces' then 'More than one person in view' when 'looking_away' then 'Looking away from the screen'
    when 'talking' then 'Talking detected' when 'noise' then 'Background noise or voices' when 'camera_off' then 'Camera turned off or blocked'
    else 'Copy or paste attempted' end;
  update public.portal_exam_attempts set proctor_warnings = warn,
    proctor_events = (case when jsonb_array_length(proctor_events) >= 200 then proctor_events - 0 else proctor_events end)
      || jsonb_build_array(jsonb_build_object('at', now(), 'kind', p_kind, 'label', label, 'warning', warn))
  where id = a.id;
  if warn > e.max_warnings then
    update public.portal_exam_attempts set auto_submit_reason = 'Submitted automatically after ' || warn || ' supervision warnings (last: ' || lower(label) || ').' where id = a.id;
    done := public.portal_exam_submit(p_session_hash, null, true);
    return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', true, 'label', label, 'result', done);
  end if;
  return jsonb_build_object('warnings', warn, 'max_warnings', e.max_warnings, 'submitted', false, 'label', label);
end $$;

do $$ declare f text; begin
  foreach f in array array['portal_exam_results(text,text)', 'portal_exam_proctor(text,text,jsonb)', 'portal_exam_candidate_exams(text,text)', 'portal_exam_paper(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Document designs: a choice of vector-native layouts, accent colour and
--    watermark, chosen by the super administrator in Document Designer.
-- ---------------------------------------------------------------------------
alter table public.institution_document_identity drop constraint if exists institution_document_identity_stationery_style_check;
alter table public.institution_document_identity_profiles drop constraint if exists institution_document_identity_profiles_stationery_style_check;
alter table public.institution_document_identity
  add constraint institution_document_identity_stationery_style_check
  check (stationery_style in ('native','ah_consult_diagonal','classic_frame','modern_band','executive_sidebar','minimal_corner'));
alter table public.institution_document_identity_profiles
  add constraint institution_document_identity_profiles_stationery_style_check
  check (stationery_style in ('native','ah_consult_diagonal','classic_frame','modern_band','executive_sidebar','minimal_corner'));
alter table public.institution_document_identity
  add column if not exists accent_color text not null default 'brand_orange',
  add column if not exists show_watermark boolean not null default true;
alter table public.institution_document_identity_profiles
  add column if not exists accent_color text not null default 'brand_orange',
  add column if not exists show_watermark boolean not null default true;
do $$ begin
  alter table public.institution_document_identity add constraint institution_document_identity_accent_check
    check (accent_color in ('brand_orange','navy','emerald','burgundy','charcoal','royal_blue'));
  alter table public.institution_document_identity_profiles add constraint institution_document_identity_profiles_accent_check
    check (accent_color in ('brand_orange','navy','emerald','burgundy','charcoal','royal_blue'));
exception when duplicate_object then null; end $$;

create or replace function public.ahct_publish_document_identity(p_profile uuid, p_actor uuid)
returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.institution_document_identity_profiles%rowtype; new_rev bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Restricted service action'; end if;
 if not exists(select 1 from public.staff where id=p_actor and role='administrator' and status='approved') then
   raise exception 'Approved administrator required'; end if;
 perform 1 from public.institution_document_identity where id=true for update;
 select * into p from public.institution_document_identity_profiles where id=p_profile for update;
 if not found then raise exception 'Identity profile not found'; end if;
 if length(btrim(p.postal_address))=0 or (length(btrim(p.phone))=0 and length(btrim(p.email))=0) then
  raise exception 'Set an official address and phone or email before publishing'; end if;
 update public.institution_document_identity_profiles set is_default=false where is_default=true and id<>p_profile;
 update public.institution_document_identity_profiles set is_default=true,status='published',
  revision=revision+1,updated_at=now(),updated_by=p_actor where id=p_profile;
 update public.institution_document_identity set
  organisation_name=p.organisation_name,organisation_tagline=p.organisation_tagline,
  postal_address=p.postal_address,phone=p.phone,email=p.email,website=p.website,
  header_alignment=p.header_alignment,stationery_style=p.stationery_style,
  accent_color=p.accent_color,show_watermark=p.show_watermark,
  logo_path=p.logo_path,logo_mime=p.logo_mime,
  revision=revision+1,updated_by=p_actor,updated_at=now() where id=true returning revision into new_rev;
 insert into public.audit_log(actor,action,target,note) values(
  p_actor,'document_identity_default_published',p_profile::text,
  'Native identity revision '||new_rev||' · design '||p.stationery_style||' · accent '||p.accent_color
 );
 return new_rev;
end $$;
revoke all on function public.ahct_publish_document_identity(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ahct_publish_document_identity(uuid,uuid) to service_role;

-- Identity for result slips. The exam-portal function turns logo_path into a
-- short-lived signed URL and never returns the path itself.
create or replace function public.portal_exam_slip_identity()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('organisation_name', organisation_name, 'organisation_tagline', organisation_tagline,
    'postal_address', postal_address, 'phone', phone, 'email', email, 'website', website,
    'stationery_style', stationery_style, 'accent_color', accent_color, 'show_watermark', show_watermark,
    'logo_path', logo_path, 'logo_mime', logo_mime)
  from public.institution_document_identity where id = true
$$;
revoke all on function public.portal_exam_slip_identity() from public, anon, authenticated;
grant execute on function public.portal_exam_slip_identity() to service_role;
