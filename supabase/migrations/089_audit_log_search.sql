-- 089: Activity log search for the Reports tab (V19.3).
-- Read-only. Returns one page of the audit log (10 by default, at most 100) filtered by
-- action type, date range and free-text search, plus the total match count and the list of
-- action types for the filter. Same access rule as audit_center: administrators, or staff
-- with read access to governance_audit.

create or replace function public.audit_search(
  p_query text default null,
  p_action text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit int default 10,
  p_offset int default 0)
returns jsonb language plpgsql security definer stable set search_path = public, pg_temp as $$
declare
  lim int := greatest(1, least(coalesce(p_limit, 10), 100));
  off int := greatest(0, least(coalesce(p_offset, 0), 100000));
  q text := nullif(btrim(coalesce(p_query, '')), '');
  pat text;
  r jsonb;
begin
  if not public.is_admin() and not public.can_read('governance_audit') then
    raise exception 'Audit access required';
  end if;
  if q is not null then
    q := left(q, 120);
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  with f as (
    select id, actor_name, action, target, note, created_at
    from public.audit_log
    where (p_action is null or action = p_action)
      and (p_from is null or created_at >= p_from)
      and (p_to is null or created_at <= p_to)
      and (pat is null or concat_ws(' ', actor_name, action, target, note) ilike pat)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc)
                      from (select * from f order by created_at desc, id desc limit lim offset off) x), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(a order by a)
                         from (select distinct action a from public.audit_log where action is not null) d), '[]'::jsonb))
  into r;
  return r;
end $$;

revoke all on function public.audit_search(text, text, timestamptz, timestamptz, int, int) from public, anon;
grant execute on function public.audit_search(text, text, timestamptz, timestamptz, int, int) to authenticated;
comment on function public.audit_search(text, text, timestamptz, timestamptz, int, int) is
  'Activity log search: 10 most recent by default, filtered by type, date range and text. Read-only.';

create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc, id desc);
