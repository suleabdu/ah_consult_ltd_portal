-- Security posture clean-up found during the V19 end-to-end assessment
-- (tests/sql/security_posture.sql). No behaviour changes for any user journey.

-- 1. student_id_reservations is only used inside SECURITY DEFINER functions
--    owned by the table owner, and every client grant was already revoked.
--    Row level security closes the gap if a grant is ever added by mistake.
alter table public.student_id_reservations enable row level security;

-- 2. Trigger functions can never be called through the API (they return
--    "trigger"), but they kept PostgreSQL's default PUBLIC execute grant.
--    Remove it so the posture check reflects what is genuinely public.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon', f.signature);
  end loop;
end $$;

-- 3. recruitment_submit_application requires a signed-in applicant (it raises
--    for auth.uid() is null). Signed-out visitors apply through the
--    recruitment-apply Edge Function instead, so anon never needs this grant.
revoke execute on function public.recruitment_submit_application(uuid, jsonb) from public, anon;
grant execute on function public.recruitment_submit_application(uuid, jsonb) to authenticated;
