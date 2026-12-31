-- V20.36: the company registration number has its own line on documents, under the name and above the slogan.
alter table public.institution_document_identity add column if not exists registration_no text not null default '';
alter table public.institution_document_identity_profiles add column if not exists registration_no text not null default '';
do $$ begin
  alter table public.institution_document_identity add constraint institution_document_identity_registration_check check (registration_no = btrim(registration_no) and length(registration_no) <= 60);
  alter table public.institution_document_identity_profiles add constraint institution_document_identity_profiles_registration_check check (registration_no = btrim(registration_no) and length(registration_no) <= 60);
exception when duplicate_object then null; end $$;

-- A number typed in front of the slogan ("RC 123456 · Training") moves to the new field. The slogan keeps its words.
do $$ declare t text; begin
  foreach t in array array['institution_document_identity', 'institution_document_identity_profiles'] loop
    execute format($q$update public.%I set registration_no = btrim(substring(organisation_tagline from '^\s*((?:RC|BN)[\s:.]*(?:No\.?\s*)?[0-9]{4,12})')),
      organisation_tagline = btrim(regexp_replace(organisation_tagline, '^\s*(RC|BN)[\s:.]*(No\.?\s*)?[0-9]{4,12}[\s·|,;–-]*', ''))
      where registration_no = '' and organisation_tagline ~ '^\s*(RC|BN)[\s:.]*(No\.?\s*)?[0-9]{4,12}([\s·|,;–-]|$)'$q$, t);
  end loop;
end $$;

create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch('public.ahct_publish_document_identity(uuid,uuid)', 'organisation_tagline=p.organisation_tagline,', 'registration_no=p.registration_no,organisation_tagline=p.organisation_tagline,');
select pg_temp.patch('public.portal_exam_slip_identity()', $a$'organisation_tagline', organisation_tagline,$a$, $b$'registration_no', registration_no, 'organisation_tagline', organisation_tagline,$b$);
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', 'organisation_name,organisation_tagline,postal_address,phone,email,website,', 'organisation_name,registration_no,organisation_tagline,postal_address,phone,email,website,');
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', 'p.organisation_name,p.organisation_tagline,', 'p.organisation_name,p.registration_no,p.organisation_tagline,');
