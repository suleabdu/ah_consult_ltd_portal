-- Website settings remain explicitly delegated and never imply governance, payment,
-- deletion or gallery permissions. Only the built-in operations role may receive it.
alter table public.role_permissions drop constraint if exists role_permissions_module_check;
alter table public.role_permissions add constraint role_permissions_module_check check (module in (
  'applications','payments','intakes','courses','lecturers','media','recruitment','hr_activities',
  'governance_team','governance_roles','governance_user_invite','governance_audit','governance_health','website_settings'
));
alter table public.role_permissions add constraint role_permissions_website_role_check
  check (module <> 'website_settings' or level='none' or role='operations');

-- No role is granted this privilege automatically. Administrators can opt in
-- operations via the normal role editor; read access never grants writes.
insert into public.role_permissions(role,module,level) values ('operations','website_settings','none')
on conflict(role,module) do nothing;

-- Public contact information joins the existing narrow public settings list.
drop policy if exists ss_public_read on public.site_settings;
create policy ss_public_read on public.site_settings for select to anon
 using (key = any(array['branding','theme','images','location','gallery','contacts']));
drop policy if exists ss_authenticated_read on public.site_settings;
create policy ss_authenticated_read on public.site_settings for select to authenticated
 using (key = any(array['branding','theme','images','location','gallery','contacts']) or public.is_admin());

-- The existing admin policy remains unchanged. A delegated editor may only
-- alter the public-facing keys, not operational keys such as official_website.
drop policy if exists ss_website_editor_insert on public.site_settings;
create policy ss_website_editor_insert on public.site_settings for insert to authenticated
 with check (public.staff_role()='operations' and public.can_write('website_settings')
   and key=any(array['branding','theme','images','location','contacts'])
   and updated_by=auth.uid() and jsonb_typeof(value)='object' and octet_length(value::text)<=32768);
drop policy if exists ss_website_editor_update on public.site_settings;
create policy ss_website_editor_update on public.site_settings for update to authenticated
 using (public.staff_role()='operations' and public.can_write('website_settings')
   and key=any(array['branding','theme','images','location','contacts']))
 with check (public.staff_role()='operations' and public.can_write('website_settings')
   and key=any(array['branding','theme','images','location','contacts'])
   and updated_by=auth.uid() and jsonb_typeof(value)='object' and octet_length(value::text)<=32768);
drop policy if exists ss_website_editor_delete on public.site_settings;
create policy ss_website_editor_delete on public.site_settings for delete to authenticated
 using (public.staff_role()='operations' and public.can_write('website_settings')
   and key=any(array['branding','theme','images','location','contacts']));

-- Image uploads are confined to branding/images. Gallery is independently
-- controlled by `media` and unrelated site-assets folders remain protected.
drop policy if exists sa_website_insert on storage.objects;
create policy sa_website_insert on storage.objects for insert to authenticated
 with check (bucket_id='site-assets' and (storage.foldername(name))[1]=any(array['branding','images'])
   and public.staff_role()='operations' and public.can_write('website_settings'));
drop policy if exists sa_website_update on storage.objects;
create policy sa_website_update on storage.objects for update to authenticated
 using (bucket_id='site-assets' and (storage.foldername(name))[1]=any(array['branding','images'])
   and public.staff_role()='operations' and public.can_write('website_settings'))
 with check (bucket_id='site-assets' and (storage.foldername(name))[1]=any(array['branding','images'])
   and public.staff_role()='operations' and public.can_write('website_settings'));
drop policy if exists sa_website_delete on storage.objects;
create policy sa_website_delete on storage.objects for delete to authenticated
 using (bucket_id='site-assets' and (storage.foldername(name))[1]=any(array['branding','images'])
   and public.staff_role()='operations' and public.can_write('website_settings'));

-- Preserve all existing role-management checks while adding the new module.
create or replace function public.admin_save_role(
 p_code text,p_name text,p_description text,p_dashboard_modules text[],p_permissions jsonb
) returns public.staff_roles language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.staff_roles%rowtype; old_role public.staff_roles%rowtype; k text; v text; who text;
 allowed constant text[] := array['applications','payments','intakes','courses','lecturers','media','recruitment','hr_activities',
   'governance_team','governance_roles','governance_user_invite','governance_audit','governance_health','website_settings'];
 super_admin boolean:=public.is_admin();
begin
 if not super_admin and not public.can_write('governance_roles') then raise exception 'Role management access required'; end if;
 if p_code is null or p_code !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'Role code must contain 2–40 lowercase letters, numbers or underscores'; end if;
 if p_code='administrator' or (not super_admin and p_code=public.staff_role()) then raise exception 'This role cannot be changed'; end if;
 if length(trim(coalesce(p_name,''))) not between 2 and 80 or length(coalesce(p_description,''))>500 then raise exception 'Enter a valid role name and description'; end if;
 if p_permissions is null or jsonb_typeof(p_permissions)<>'object' then raise exception 'Role permissions must be an object'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ahct_role_change:'||p_code,0));
 select * into old_role from public.staff_roles where code=p_code for update;
 if found then
   if not public.action_allowed('governance.role.edit') then raise exception 'You do not have permission to edit roles'; end if;
 else
   if not public.action_allowed('governance.role.create') then raise exception 'You do not have permission to create roles'; end if;
 end if;
 if not super_admin and found and (old_role.is_system or not public.governance_role_within_scope(p_code)) then raise exception 'This role requires an administrator to change it'; end if;
 for k,v in select key,value from jsonb_each_text(p_permissions) loop
   if not (k=any(allowed)) or v is null or v not in ('none','read','write') then raise exception 'Invalid permission for module %',k; end if;
   if k='website_settings' and v<>'none' and p_code<>'operations' then raise exception 'Website settings can only be assigned to Operations'; end if;
   if k in ('governance_audit','governance_health') and v='write' then raise exception '% is read only',k; end if;
   if k='governance_user_invite' and v='read' then raise exception 'Staff invitations are either enabled or disabled'; end if;
   if not super_admin and v<>'none' and (k like 'governance\_%' escape '\' or
      (case v when 'write' then 2 when 'read' then 1 else 0 end) >
      (case public.perm(k) when 'write' then 2 when 'read' then 1 else 0 end)) then
     raise exception 'Cannot grant privileges outside your authorized scope';
   end if;
 end loop;
 if exists(select 1 from unnest(coalesce(p_dashboard_modules,'{}'::text[])) d where not (d=any(allowed)) or coalesce(p_permissions->>d,'none')='none') then
   raise exception 'Dashboard modules must have at least read permission';
 end if;
 insert into public.staff_roles(code,name,description,dashboard_modules)
 values(p_code,trim(p_name),trim(coalesce(p_description,'')),coalesce(p_dashboard_modules,'{}'))
 on conflict(code) do update set name=excluded.name,description=excluded.description,
 dashboard_modules=excluded.dashboard_modules,updated_at=now() returning * into r;
 -- A delegated editor cannot create a role that lacks any of their own restrictions.
 if not super_admin then
   insert into public.role_action_restrictions(role,action)
     select p_code,action from public.role_action_restrictions where role=public.staff_role()
     on conflict do nothing;
 end if;
 foreach k in array allowed loop
   insert into public.role_permissions(role,module,level) values(p_code,k,coalesce(p_permissions->>k,'none'))
   on conflict(role,module) do update set level=excluded.level;
 end loop;
 select full_name into who from public.staff where id=auth.uid();
 insert into public.audit_log(actor,actor_name,action,target,note)
 values(auth.uid(),who,'staff_role_saved',p_code,'Role settings and permissions updated');
 return r;
end $$;

