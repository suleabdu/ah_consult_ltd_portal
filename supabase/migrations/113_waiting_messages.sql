-- V20.28: emails that have waited more than a week are held until an administrator sends or cancels them.
-- Old notices ("Payment verified" from months ago) must not all go out on the day an email sender is switched on.
alter table public.communication_outbox add column if not exists released_at timestamptz;

create or replace function public.claim_communication_jobs(p_worker text,p_limit int default 25)
returns setof public.communication_outbox language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_worker is null or length(trim(p_worker))<8 then raise exception 'Invalid worker id'; end if;
 return query with picked as (
  select id from public.communication_outbox where status in ('queued','failed')
   and (next_attempt_at is null or next_attempt_at<=now()) and attempts<8
   and (channel<>'email' or attempts>0 or released_at is not null or created_at>now()-interval '7 days')
   and public.communication_channel_allowed(channel)
  order by created_at for update skip locked limit greatest(1,least(coalesce(p_limit,25),100))
 ) update public.communication_outbox q set status='processing',attempts=q.attempts+1,last_attempt_at=now(),locked_by=p_worker,locked_at=now() from picked where q.id=picked.id returning q.*;
end $$;
revoke all on function public.claim_communication_jobs(text,integer) from public,anon,authenticated;
grant execute on function public.claim_communication_jobs(text,integer) to service_role;

-- What is waiting, by subject. No recipient or message text is returned.
create or replace function public.communication_waiting()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or public.is_admin() is not true then raise exception using errcode='42501',message='Super administrator access required'; end if;
 return (select jsonb_build_object('total',count(*),'held',count(*) filter (where w.held),'groups',
   coalesce((select jsonb_agg(g order by g.held desc,g.oldest) from (select x.subject,x.held,count(*) n,min(x.created_at) oldest,max(x.created_at) newest from
     (select coalesce(nullif(subject,''),'No subject') subject,created_at,(attempts=0 and released_at is null and created_at<=now()-interval '7 days') held from public.communication_outbox where channel='email' and status='queued') x group by 1,2) g),'[]'::jsonb))
  from (select (attempts=0 and released_at is null and created_at<=now()-interval '7 days') held from public.communication_outbox where channel='email' and status='queued') w);
end $$;
revoke all on function public.communication_waiting() from public,anon;
grant execute on function public.communication_waiting() to authenticated;

-- Cancel or release the held emails. p_expected is the number the administrator saw, so a list that changed is not acted on unseen.
create or replace function public.communication_decide_held(p_action text,p_expected int,p_reason text)
returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare n int; ids bigint[]; first_day date; last_day date; why text:=left(regexp_replace(trim(coalesce(p_reason,'')),'\s+',' ','g'),300);
begin
 if auth.uid() is null or public.is_admin() is not true then raise exception using errcode='42501',message='Super administrator access required'; end if;
 if p_action is null or p_action not in ('cancel','send') then raise exception using errcode='22023',message='Choose cancel or send.'; end if;
 if length(why)<5 then raise exception using errcode='22023',message='Write a reason (at least 5 characters).'; end if;
 select array_agg(h.id),count(*),min(h.created_at)::date,max(h.created_at)::date into ids,n,first_day,last_day from (select id,created_at from public.communication_outbox
  where channel='email' and status='queued' and attempts=0 and released_at is null and created_at<=now()-interval '7 days' for update) h;
 if n=0 then raise exception using errcode='P0002',message='No held emails are left.'; end if;
 if n is distinct from p_expected then raise exception using errcode='40001',message='The list has changed. Look at it again before you decide.'; end if;
 if p_action='cancel' then update public.communication_outbox set status='cancelled',last_error='Cancelled by administrator' where id=any(ids);
 else update public.communication_outbox set released_at=now() where id=any(ids); end if;
 insert into public.audit_log(actor,actor_name,action,target,note) values(auth.uid(),public.staff_name_or(),case p_action when 'cancel' then 'old_emails_cancelled' else 'old_emails_released' end,n||' email'||case when n=1 then '' else 's' end,
  'Written '||to_char(first_day,'FMDD Mon YYYY')||' to '||to_char(last_day,'FMDD Mon YYYY')||' · Reason: '||why);
 return n;
end $$;
revoke all on function public.communication_decide_held(text,int,text) from public,anon;
grant execute on function public.communication_decide_held(text,int,text) to authenticated;

do $$ declare d text:=pg_get_functiondef('public.system_alert_scan()'::regprocedure); a text:='The message sender is not set up or has stopped.'; begin
 if position(a in d)=0 then raise exception 'system_alert_scan has changed; update migration 113'; end if;
 execute replace(d,a,a||' Emails older than a week wait for your decision in Settings, Communications & AI.');
end $$;
