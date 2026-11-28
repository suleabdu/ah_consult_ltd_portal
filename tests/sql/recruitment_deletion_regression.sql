-- Run only against a new, disposable PostgreSQL database with a superuser.
-- psql -v ON_ERROR_STOP=1 -f tests/sql/recruitment_deletion_regression.sql
\set ON_ERROR_STOP on
begin;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
create table public.staff(id uuid primary key, full_name text, role text, status text);
create function public.is_admin() returns boolean language sql stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role='administrator' and status='approved') $$;
create function public.can_write(text) returns boolean language sql stable as $$ select exists(select 1 from public.staff where id=auth.uid() and role in ('administrator','hr') and status='approved') $$;
create function public.can_read(text) returns boolean language sql stable as $$ select public.can_write($1) $$;
create table public.audit_log(actor uuid,actor_name text,action text,target text,note text);
create table public.recruitment_vacancies(id uuid primary key,title text not null);
create table public.recruitment_applications(id uuid primary key, vacancy_id uuid references public.recruitment_vacancies(id), full_name text, cv_path text,passport_path text,attachments jsonb not null default '[]',answers jsonb not null default '{}',question_snapshot jsonb not null default '[]');
insert into auth.users values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
insert into public.staff values ('11111111-1111-4111-8111-111111111111','HR','hr','approved'),('22222222-2222-4222-8222-222222222222','Admin','administrator','approved'),('33333333-3333-4333-8333-333333333333','Viewer','viewer','approved');
insert into public.recruitment_vacancies values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Architect');
insert into public.recruitment_applications values
 ('aaaaaaaa-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Candidate One','unique/cv.pdf','unique/photo.jpg','["shared/portfolio.pdf"]','{"question":"shared/portfolio.pdf"}','[{"id":"question","kind":"file"}]'),
 ('aaaaaaaa-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Candidate Two',null,null,'["shared/portfolio.pdf"]','{}','[]');
\ir ../../supabase/migrations/060_recruitment_deletion_requests.sql
\ir ../../supabase/migrations/061_recruitment_document_identifiers.sql
do $$
declare req public.recruitment_deletion_requests%rowtype; another public.recruitment_deletion_requests%rowtype; out jsonb; before_serial bigint;
begin
 if (select count(*) from public.recruitment_application_documents)<>4 then raise exception 'Document backfill failed'; end if;
 select serial into before_serial from public.recruitment_application_documents where application_id='aaaaaaaa-0000-4000-8000-000000000001' and storage_path='unique/cv.pdf';
 update public.recruitment_vacancies set title='Senior Architect' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 if not exists(select 1 from public.recruitment_application_documents where serial=before_serial and job_title_snapshot='Architect') then raise exception 'Document identifier changed after rename'; end if;
 if has_function_privilege('authenticated','public.recruitment_finalize_deletion(uuid)','EXECUTE') or not has_function_privilege('service_role','public.recruitment_finalize_deletion(uuid)','EXECUTE') then raise exception 'Finalization grants are unsafe'; end if;
 if has_table_privilege('authenticated','public.recruitment_deletion_requests','UPDATE') then raise exception 'Requests must not be directly writable'; end if;
 perform set_config('test.actor','33333333-3333-4333-8333-333333333333',true);
 begin perform public.recruitment_request_deletion('aaaaaaaa-0000-4000-8000-000000000001','A valid request reason'); raise exception 'Unauthorized request accepted';
 exception when raise_exception then if sqlerrm<>'Recruitment management access required' then raise; end if; end;
 perform set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
 req:=public.recruitment_request_deletion('aaaaaaaa-0000-4000-8000-000000000001','Duplicate application record');
 begin perform public.recruitment_approve_deletion(req.id); raise exception 'HR approved deletion';
 exception when raise_exception then if sqlerrm<>'Super administrator access required' then raise; end if; end;
 if not exists(select 1 from public.recruitment_applications where id=req.application_id) then raise exception 'Request deleted the application'; end if;
 perform set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
 begin perform public.recruitment_approve_deletion(req.id); raise exception 'Shared document deletion accepted';
 exception when raise_exception then if sqlerrm<>'This application has documents shared with another application; contact an administrator' then raise; end if; end;
 if (select status from public.recruitment_deletion_requests where id=req.id)<>'pending' then raise exception 'Shared document check changed request status'; end if;
 update public.recruitment_applications set attachments='[]' where id='aaaaaaaa-0000-4000-8000-000000000002';
 out:=public.recruitment_approve_deletion(req.id);
 if out->>'status'<>'approved' or jsonb_array_length(out->'paths')<>3 then raise exception 'Approval or authoritative paths incorrect'; end if;
 if not exists(select 1 from public.recruitment_applications where id=req.application_id) then raise exception 'Approval deleted the application before storage cleanup'; end if;
 out:=public.recruitment_finalize_deletion(req.id);
 if out->>'status'<>'completed' or exists(select 1 from public.recruitment_applications where id=req.application_id) then raise exception 'Final deletion failed'; end if;
 if exists(select 1 from public.recruitment_application_documents where application_id=req.application_id) then raise exception 'Document identifiers were not cascaded'; end if;
 if not exists(select 1 from public.recruitment_deletion_requests where id=req.id and status='completed' and application_id is null and application_ref=req.application_id) then raise exception 'Deletion audit record not retained'; end if;
 perform set_config('test.actor','11111111-1111-4111-8111-111111111111',true);
 another:=public.recruitment_request_deletion('aaaaaaaa-0000-4000-8000-000000000002','Duplicate application record');
 perform set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
 perform public.recruitment_reject_deletion(another.id,'Application must be retained');
 if not exists(select 1 from public.recruitment_applications where id=another.application_id) or (select status from public.recruitment_deletion_requests where id=another.id)<>'rejected' then raise exception 'Rejection did not preserve application'; end if;
 insert into public.recruitment_applications values ('aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Candidate Three','new/cv.pdf',null,'[]','{}','[]');
 if not exists(select 1 from public.recruitment_application_documents where application_id='aaaaaaaa-0000-4000-8000-000000000003' and storage_path='new/cv.pdf' and job_title_snapshot='Senior Architect') then raise exception 'New document identifier was not assigned'; end if;
 insert into public.recruitment_applications values ('aaaaaaaa-0000-4000-8000-000000000004','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Candidate Three','other/cv.pdf',null,'[]','{}','[]');
 if (select count(distinct serial) from public.recruitment_application_documents where application_id in ('aaaaaaaa-0000-4000-8000-000000000003','aaaaaaaa-0000-4000-8000-000000000004'))<>2 then raise exception 'Same-name applicants have duplicate document serials'; end if;
 select serial into before_serial from public.recruitment_application_documents where application_id='aaaaaaaa-0000-4000-8000-000000000003';
 update public.recruitment_vacancies set title='Lead Architect' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 if not exists(select 1 from public.recruitment_application_documents where serial=before_serial and job_title_snapshot='Senior Architect' and applicant_name_snapshot='Candidate Three') then raise exception 'Identifier snapshots changed after creation'; end if;
 raise notice 'Recruitment deletion permissions, shared paths, audit and document identifiers passed';
end $$;
grant usage on schema auth to authenticated;
grant select on public.staff to authenticated;
set local role authenticated;
select set_config('test.actor','33333333-3333-4333-8333-333333333333',true);
do $$ begin if exists(select 1 from public.recruitment_application_documents) then raise exception 'Unauthorized role can read document identifiers'; end if; end $$;
select set_config('test.actor','22222222-2222-4222-8222-222222222222',true);
do $$ begin if not exists(select 1 from public.recruitment_application_documents) then raise exception 'Authorized admin cannot read document identifiers'; end if; end $$;
reset role;
rollback;
