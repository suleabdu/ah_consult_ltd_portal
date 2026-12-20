-- ===== 091: staff two-factor status (V20.0) =====
-- Two-factor sign-in for staff stays OPTIONAL (owner decision, 20 December 2026): staff may set up
-- an authenticator app at sign-in or skip it. This adds only a read-only list for administrators
-- showing who has set one up, used by Admin dashboard > Users & accounts. Resetting a lost
-- authenticator is done by the admin-settings Edge Function ("mfa_reset").

create or replace function public.staff_two_factor_status()
returns table(staff_id uuid, full_name text, email text, role text, has_authenticator boolean, authenticator_added timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can view two-factor status.' using errcode = '42501';
  end if;
  return query
    select s.id, s.full_name, s.email, s.role,
           exists(select 1 from auth.mfa_factors f where f.user_id = s.id and f.status = 'verified'),
           (select min(f.created_at) from auth.mfa_factors f where f.user_id = s.id and f.status = 'verified')
    from public.staff s
    where s.status = 'approved'
    order by 5, s.full_name;
end $$;
revoke all on function public.staff_two_factor_status() from public, anon;
grant execute on function public.staff_two_factor_status() to authenticated;
