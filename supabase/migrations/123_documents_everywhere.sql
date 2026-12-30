-- V20.34: one design and one wording for every document, old and new.
-- * A document opens in the latest design. What it says (names, marks, amounts, dates, signatures, Document ID) stays as issued:
--   those facts are kept with the document, and the first PDF stays in the private archive.
-- * A design is deleted with one click and can be put back for 30 days. Deleting the one in use goes back to the AH default.
-- * A transcript or result statement that was withdrawn, because a result changed, can be issued again.

-- ---------- copies in the latest look ----------
alter table public.document_style_reprints add column if not exists look text;
update public.document_style_reprints set look='i'||identity_revision where look is null;
alter table public.document_style_reprints alter column look set not null;
alter table public.document_style_reprints drop constraint if exists document_style_reprints_pkey;
alter table public.document_style_reprints add primary key (document_id,look);

-- ---------- designs: delete and undo ----------
alter table public.institution_document_identity_profiles add column if not exists deleted_at timestamptz;
alter table public.institution_document_identity_profiles add column if not exists was_default boolean not null default false;
alter table public.institution_document_identity_profiles drop constraint if exists identity_profile_in_use_not_deleted;
alter table public.institution_document_identity_profiles add constraint identity_profile_in_use_not_deleted check (not (is_default and deleted_at is not null));

create or replace function public.ahct_delete_document_identity(p_profile uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.institution_document_identity_profiles%rowtype; fresh uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Restricted service action'; end if;
 if not exists(select 1 from public.staff where id=p_actor and role='administrator' and status='approved') then
  raise exception 'Approved administrator required'; end if;
 perform 1 from public.institution_document_identity where id=true for update;
 select * into p from public.institution_document_identity_profiles where id=p_profile and deleted_at is null for update;
 if not found then raise exception 'This design was already deleted'; end if;
 if p.is_default then
  -- The AH design, with the same name, address and contact details: only the look goes back.
  insert into public.institution_document_identity_profiles(label,letterhead_name,organisation_name,organisation_tagline,postal_address,phone,email,website,
    header_alignment,stationery_style,accent_color,show_watermark,status,is_default,updated_by)
   values('AH default design',p.letterhead_name,p.organisation_name,p.organisation_tagline,p.postal_address,p.phone,p.email,p.website,
    'left','ah_consult_diagonal','brand_orange',true,'draft',false,p_actor) returning id into fresh;
  perform public.ahct_publish_document_identity(fresh,p_actor);
 end if;
 update public.institution_document_identity_profiles set deleted_at=now(),was_default=p.is_default,is_default=false,updated_by=p_actor,updated_at=now() where id=p_profile;
 insert into public.audit_log(actor,action,target,note) values(p_actor,'document_design_deleted',p_profile::text,
  p.label||case when p.is_default then ' · it was in use; documents now use the AH default design' else '' end);
 return jsonb_build_object('switched',p.is_default,'profile_id',p_profile);
end $$;

create or replace function public.ahct_restore_document_identity(p_profile uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.institution_document_identity_profiles%rowtype; stand_in uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Restricted service action'; end if;
 if not exists(select 1 from public.staff where id=p_actor and role='administrator' and status='approved') then
  raise exception 'Approved administrator required'; end if;
 perform 1 from public.institution_document_identity where id=true for update;
 select * into p from public.institution_document_identity_profiles where id=p_profile and deleted_at is not null for update;
 if not found then raise exception 'This design can no longer be put back'; end if;
 update public.institution_document_identity_profiles set deleted_at=null,was_default=false,updated_by=p_actor,updated_at=now() where id=p_profile;
 -- It goes back into use only while the default design made in its place is still in use; that one is then removed.
 if p.was_default then
  select id into stand_in from public.institution_document_identity_profiles where is_default and label='AH default design' and logo_path is null and created_at>=p.deleted_at;
 end if;
 if stand_in is not null then
  perform public.ahct_publish_document_identity(p_profile,p_actor);
  delete from public.institution_document_identity_profiles where id=stand_in and not is_default;
 end if;
 insert into public.audit_log(actor,action,target,note) values(p_actor,'document_design_restored',p_profile::text,p.label);
 return jsonb_build_object('in_use',stand_in is not null,'profile_id',p_profile);
end $$;

-- A deleted design cannot be published by its id.
create or replace function public.identity_profile_guard() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if new.is_default and not old.is_default and new.deleted_at is not null then raise exception 'This design was deleted. Put it back first.'; end if;
 return new;
end $$;
drop trigger if exists identity_profile_guard on public.institution_document_identity_profiles;
create trigger identity_profile_guard before update on public.institution_document_identity_profiles for each row execute function public.identity_profile_guard();

-- ---------- wording: earlier versions ----------
-- The text of an earlier version, so it can be shown and used again.
create or replace function public.document_wording_versions(p_key text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.has_role('administrator') then raise exception using errcode='42501',message='Administrator required'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('version',v.version,'date',v.created_at,'current',v.version=t.version,'body_text',coalesce(v.body_text,''),
    'signatory_name',coalesce(v.signatory_name,''),'signatory_title',coalesce(v.signatory_title,''),'footer_text',coalesce(v.footer_text,'')) order by v.version desc)
   from public.document_templates t join lateral (select * from public.document_template_versions x where x.template_key=t.key and x.retired_at is null and x.snapshot_complete
     order by x.version desc limit 11) v on true where t.key=p_key),'[]'::jsonb);
end $$;

-- One click removes an earlier version, one click puts it back. The version in use stays.
create or replace function public.document_wording_remove(p_key text, p_version integer, p_undo boolean default false)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 if auth.uid() is null or not public.has_role('administrator') then raise exception using errcode='42501',message='Administrator required'; end if;
 if not p_undo then return public.admin_retire_document_template_revision(p_key,p_version,'Removed from the Documents page'); end if;
 update public.document_template_versions set retired_at=null,retired_by=null,retirement_reason=null where template_key=p_key and version=p_version and retired_at is not null;
 get diagnostics n=row_count; if n=0 then raise exception using errcode='P0002',message='This version is already there'; end if;
 insert into public.audit_log(actor,action,target,note) values(auth.uid(),'document_revision_restored',p_key,'Version '||p_version||' put back');
 return true;
end $$;

-- ---------- issue again after a result changed ----------
-- The withdrawn document keeps its own record and archive under another key, and a new one is issued with a new Document ID.
create or replace function public.document_make_room(p_application uuid, p_key text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.student_documents set document_key=p_key||':replaced:'||id
  where application_id=p_application and document_key=p_key and status='replaced' and metadata ? 'pdf_path';
end $$;

do $$
declare f text; d text; a text:=$a$    insert into public.student_documents(user_id,application_id,title,document_type,status,document_key,issued_at,metadata)$a$;
begin
 foreach f in array array['admin_issue_academic_records','admin_issue_result_statements'] loop
  d:=pg_get_functiondef(('public.'||f)::regproc);
  if position('document_make_room' in d)=0 then
   if position(a in d)=0 then raise exception 'Cannot update %',f; end if;
   execute replace(d,a,'    perform public.document_make_room(aid,'||quote_literal(case f when 'admin_issue_academic_records' then 'academic_transcript' else 'result_statement' end)||');'||chr(10)||a);
  end if;
 end loop;
end $$;

-- ---------- the Students list ----------
-- Package progress, fee owed and documents issued, for everyone admitted. The same people may read it as the fees list.
create or replace function public.admin_students_overview()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not (coalesce(public.can_read('applications'),false) or coalesce(public.can_read('payments'),false)) then raise exception using errcode='42501', message='Your role cannot see this list.'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'owed',b.owed,'documents',coalesce(d.n,0),'total',coalesce(c.total,0),'done',coalesce(c.done,0),'later',coalesce(c.later,0)))
  from public.applications a cross join lateral public.fee_balance(a.id) b
  left join (select application_id,count(*) n from public.student_documents where status='available' group by 1) d on d.application_id=a.id
  left join lateral (select count(*) total,count(*) filter (where public.course_passed(ac.application_id,ac.course_code)) done,count(*) filter (where ac.taking='later') later
    from public.application_courses ac where a.package_code is not null and ac.application_id=a.id and ac.in_package) c on true
  where a.admission_decision='approved' and a.status<>'expired'),'[]'::jsonb);
end $$;

-- ---------- who may call what ----------
revoke all on function public.ahct_delete_document_identity(uuid,uuid), public.ahct_restore_document_identity(uuid,uuid), public.document_make_room(uuid,text), public.identity_profile_guard() from public,anon,authenticated;
grant execute on function public.ahct_delete_document_identity(uuid,uuid), public.ahct_restore_document_identity(uuid,uuid) to service_role;
revoke all on function public.document_wording_versions(text), public.document_wording_remove(text,integer,boolean) from public,anon;
grant execute on function public.document_wording_versions(text), public.document_wording_remove(text,integer,boolean) to authenticated;
revoke all on function public.admin_students_overview() from public,anon;
grant execute on function public.admin_students_overview() to authenticated;
