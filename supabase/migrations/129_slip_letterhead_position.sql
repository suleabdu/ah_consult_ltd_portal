-- V20.38: result slips use the saved letterhead position, and deleting the design in use keeps that position.
create or replace function pg_temp.patch(p_fn text, p_was text, p_now text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_fn::regprocedure), chr(13), '');
begin
  if position(p_now in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_was, ''))) / length(p_was) <> 1 then raise exception 'patch % : expected one match for %', p_fn, left(p_was, 60); end if;
  execute replace(d, p_was, p_now);
end $$;
select pg_temp.patch('public.portal_exam_slip_identity()', $a$'stationery_style', stationery_style,$a$, $b$'header_alignment', header_alignment, 'stationery_style', stationery_style,$b$);
select pg_temp.patch('public.ahct_delete_document_identity(uuid,uuid)', $a$'left','ah_consult_diagonal'$a$, $b$p.header_alignment,'ah_consult_diagonal'$b$);
