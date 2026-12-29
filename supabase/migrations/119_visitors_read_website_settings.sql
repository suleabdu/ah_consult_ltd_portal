-- V20.31: visitors who are not signed in can read the public website settings again.
-- The write rule is for signed-in administrators only, as in migration 045, so it is no longer tested for visitors.
drop policy if exists ss_write on public.site_settings;
create policy ss_write on public.site_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_settings' and ('public' = any(roles) or ('anon' = any(roles) and policyname <> 'ss_public_read'))) then
    raise exception 'site_settings still has a rule for visitors other than ss_public_read';
  end if;
end $$;
