-- HR may inspect delivery progress, but never receives BCC recipients, message
-- bodies, provider credentials or raw provider errors through this function.
create or replace function public.recruitment_feedback_tracking(
  p_application uuid default null, p_limit integer default 100
) returns jsonb language plpgsql security definer stable set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.can_read('recruitment') then
    raise exception 'Recruitment access required';
  end if;
  with entries as (
    select 'queue:'||q.id::text as event_id,a.id as application_id,a.full_name,v.title as vacancy_title,
      q.channel,q.subject,q.created_at,q.sent_at,q.delivered_at,q.next_attempt_at,q.attempts,q.last_attempt_at,
      case
        when q.status='cancelled' then 'cancelled'
        when q.status='failed' then 'failed'
        when q.status='processing' then 'processing'
        when q.status='queued' and q.last_error is not null then 'retrying'
        when q.status='queued' then 'queued'
        when q.status='sent' and q.channel='whatsapp' and q.provider_status='read' then 'read'
        when q.status='sent' and q.channel='whatsapp' and q.provider_status='delivered' then 'delivered'
        when q.status='sent' and q.provider_status='failed' then 'provider_failed'
        when q.status='sent' then 'accepted'
        else 'unknown' end as tracking_status,
      case
        when q.last_error is null then null
        when q.last_error ilike '%not configured%' or q.last_error ilike '%not enabled%' then 'The messaging provider may need configuration.'
        when q.last_error ilike '%consent%' or q.last_error ilike '%opt%in%' or q.last_error ilike '%opt%out%' then 'The recipient is not eligible for this channel.'
        when q.last_error ilike '%24-hour%' or q.last_error ilike '%24 hour%' then 'The WhatsApp conversation window is no longer open.'
        else 'The provider reported an error. Contact an administrator for details.' end as issue
    from public.communication_outbox q
    join public.recruitment_applications a on a.id::text=q.metadata->>'application_id'
    join public.recruitment_vacancies v on v.id=a.vacancy_id
    where q.metadata->>'source'='recruitment_feedback' and (p_application is null or a.id=p_application)
    union all
    -- The wa.me action only prepares a link. It cannot establish that the HR
    -- user actually sent the message or that the applicant received it.
    select 'manual:'||l.id::text,a.id,a.full_name,v.title,'whatsapp_manual',null::text,
      l.created_at,null::timestamptz,null::timestamptz,null::timestamptz,0,null::timestamptz,
      'manual_unknown',null::text
    from public.audit_log l
    join public.recruitment_applications a on a.id::text=l.target
    join public.recruitment_vacancies v on v.id=a.vacancy_id
    where l.action='recruitment_whatsapp_link_prepared' and (p_application is null or a.id=p_application)
  )
  select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at desc,item.event_id desc),'[]'::jsonb)
    into result
    from (select * from entries order by created_at desc,event_id desc limit greatest(1,least(coalesce(p_limit,100),250))) item;
  return result;
end $$;
revoke all on function public.recruitment_feedback_tracking(uuid,integer) from public,anon;
grant execute on function public.recruitment_feedback_tracking(uuid,integer) to authenticated;
