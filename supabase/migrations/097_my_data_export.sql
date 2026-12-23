-- V20.6: a student or applicant can download a copy of their own records, just after entering their password again.
-- Only the signed-in person's rows are read. Staff notes, provider data, device details and exam answers are left out.
create or replace function public.my_data_export()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); mine uuid[]; r jsonb;
begin
  if me is null then raise exception using errcode = '42501', message = 'Please sign in again.'; end if;
  if not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) x
     where x->>'method' = 'password' and (x->>'timestamp') ~ '^\d{1,12}$' and to_timestamp((x->>'timestamp')::bigint) > now() - interval '10 minutes')
    then raise exception using errcode = '42501', message = 'Enter your password again to download your information.'; end if;
  if not public.check_rate_limit('mydata:' || me::text, 10, 86400) then raise exception using errcode = '54000', message = 'You have downloaded your information several times today. Try again tomorrow.'; end if;
  select coalesce(array_agg(id), '{}') into mine from public.applications where user_id = me;
  select jsonb_build_object(
    'made_at', now(),
    'profile', (select jsonb_build_object('full_name', full_name, 'email', email, 'phone', phone, 'whatsapp', whatsapp_e164, 'whatsapp_agreed_at', whatsapp_opt_in_at, 'account_created', created_at) from public.profiles where id = me),
    'message_choices', (select jsonb_build_object('email', email_enabled, 'sms', sms_enabled, 'whatsapp', whatsapp_enabled) from public.communication_preferences where user_id = me),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('started', a.created_at, 'intake', i.label, 'status', a.status, 'decision', a.admission_decision, 'decision_note', a.admission_note, 'student_id', a.student_id,
        'total_ngn', a.total_ngn, 'paid_at', a.paid_at, 'submitted_at', a.submitted_at, 'photo_on_file', a.passport_path is not null, 'details', a.form_data - 'idempotencyKey',
        'other_answers', (select coalesce(jsonb_agg(jsonb_build_object('question', x->>'label', 'answer', x->'value')), '[]'::jsonb) from jsonb_array_elements(a.extra_answers) x),
        'courses', (select coalesce(jsonb_agg(jsonb_build_object('course', coalesce(c.name, ac.course_code), 'code', ac.course_code, 'fee_ngn', ac.fee_ngn, 'deferred', ac.deferred)), '[]'::jsonb) from public.application_courses ac left join public.courses c on c.code = ac.course_code where ac.application_id = a.id)) order by a.created_at)
      from public.applications a left join public.intakes i on i.id = a.intake_id where a.id = any (mine)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('paid_at', paid_at, 'reference', reference, 'amount_ngn', paid_ngn, 'provider', provider) order by paid_at) from public.payments where application_id = any (mine)), '[]'::jsonb),
    'added_courses', coalesce((select jsonb_agg(jsonb_build_object('course', course_code, 'fee_ngn', fee_ngn, 'status', status, 'requested', created_at) order by created_at) from public.course_additions where application_id = any (mine)), '[]'::jsonb),
    'deferral_requests', coalesce((select jsonb_agg(jsonb_build_object('asked', created_at, 'courses', course_codes, 'reason', reason, 'status', status, 'reply', admin_note) order by created_at) from public.deferments where application_id = any (mine)), '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('lecture', l.title, 'course', l.course_code, 'held', l.held_at, 'status', t.status) order by l.held_at) from public.lecture_attendance t join public.lectures l on l.id = t.lecture_id where t.application_id = any (mine)), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('assignment', g.title, 'course', g.course_code, 'sent', s.submitted_at, 'answer', s.body, 'file_sent', s.file_path is not null, 'marks', s.marks, 'feedback', s.feedback) order by s.submitted_at) from public.submissions s left join public.assignments g on g.id = s.assignment_id where s.user_id = me), '[]'::jsonb),
    'results', coalesce((select jsonb_agg(jsonb_build_object('course', course_code, 'total', total, 'grade', band, 'published', published_at) order by published_at) from public.exam_results where application_id = any (mine) and published_at is not null), '[]'::jsonb),
    'exams', coalesce((select jsonb_agg(jsonb_build_object('exam', e.title, 'course', e.course_code, 'started', t.started_at, 'sent', t.submitted_at, 'score', case when e.results_published_at is not null then t.final_score end, 'out_of', case when e.results_published_at is not null then t.max_score end) order by t.started_at)
      from public.portal_exam_attempts t join public.portal_exam_candidates c on c.id = t.candidate_id join public.portal_exams e on e.id = t.exam_id where c.user_id = me or c.application_id = any (mine)), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('document', title, 'issued', issued_at, 'status', status) order by created_at) from public.student_documents where user_id = me), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('sent', created_at, 'title', title, 'message', message) order by created_at) from public.student_notifications where user_id = me), '[]'::jsonb),
    'feedback_given', coalesce((select jsonb_agg(jsonb_build_object('course', course_code, 'rating', rating, 'comment', comment, 'given', created_at) order by created_at) from public.student_feedback where application_id = any (mine)), '[]'::jsonb),
    'job_applications', coalesce((select jsonb_agg(jsonb_build_object('vacancy', v.title, 'sent', q.submitted_at, 'full_name', q.full_name, 'email', q.email, 'phone', q.phone, 'answers', q.answers) order by q.submitted_at) from public.recruitment_applications q left join public.recruitment_vacancies v on v.id = q.vacancy_id where q.user_id = me), '[]'::jsonb)
  ) into r;
  insert into public.audit_log(actor, actor_name, action, target, note)
    values (me, coalesce(r->'profile'->>'full_name', 'Applicant'), 'my_data.downloaded', 'Own records', 'The account holder downloaded a copy of their own information');
  return r;
end $$;
revoke all on function public.my_data_export() from public, anon;
grant execute on function public.my_data_export() to authenticated;
