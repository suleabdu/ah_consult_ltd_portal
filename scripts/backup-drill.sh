#!/usr/bin/env bash
# Backup and restore practice (V20.6). Fills a LOCAL scratch database with invented records, backs it up, restores the
# copy into a new database and compares the two: every table's rows, functions, access rules, triggers, constraints and
# permissions. Refuses hosted databases. scripts/test-sql.sh runs it; by hand:
#   DATABASE_URL=postgres:///hub_test bash scripts/backup-drill.sh
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a local scratch database}"
case "$DATABASE_URL" in *supabase.co*|*supabase.com*|*pooler*) echo "Refusing: this practice is for a local scratch database only."; exit 1;; esac
COPY=hub_restore_drill
q() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qAt "$@"; }
[ "$(q -c 'select current_database()')" != "$COPY" ] || { echo "Refusing: DATABASE_URL is the copy itself."; exit 1; }
base="${DATABASE_URL%%\?*}"; opts=""; [ "$base" = "$DATABASE_URL" ] || opts="?${DATABASE_URL#*\?}"
COPY_URL="${base%/*}/$COPY$opts"
file="$(mktemp)"; trap 'rm -f "$file" "$file".*; q -c "drop database if exists $COPY" >/dev/null 2>&1 || true' EXIT

q <<'SQL'
insert into auth.users(id, email) select ('00000000-0000-0000-0000-0000000d' || lpad(n::text, 4, '0'))::uuid, 'drill' || n || '@example.test' from generate_series(1, 200) n on conflict do nothing;
insert into public.courses(code, name, category, fee_ngn) values ('DRILL', 'Practice course', 'Practice', 1000) on conflict do nothing;
insert into public.intakes(id, label, year, month, opens_at, closes_at, is_active) values ('00000000-0000-0000-0000-0000000e0001', 'Practice', 2040, 1, now(), now() + interval '1 day', false) on conflict do nothing;
insert into public.applications(id, user_id, intake_id, status, form_data) select ('00000000-0000-0000-0000-0000000f' || lpad(n::text, 4, '0'))::uuid, ('00000000-0000-0000-0000-0000000d' || lpad(n::text, 4, '0'))::uuid, '00000000-0000-0000-0000-0000000e0001', 'draft', jsonb_build_object('surname', 'Ọmọ ' || n, 'note', E'line one\nline "two"') from generate_series(1, 200) n on conflict do nothing;
insert into public.payments(application_id, reference, expected_ngn, paid_ngn) select ('00000000-0000-0000-0000-0000000f' || lpad(n::text, 4, '0'))::uuid, 'DRILL-' || n, 1000, 1000 from generate_series(1, 50) n on conflict do nothing;
SQL

# One line for each thing that must survive: name and fingerprint. (PostgreSQL adds or drops redundant brackets when it
# rewrites a check rule, so brackets are ignored there.)
fingerprint() {
  psql "$1" -v ON_ERROR_STOP=1 -qAt <<'SQL' | LC_ALL=C sort
select format('select %L || count(*) || %L || coalesce(md5(string_agg(md5(t::text), %L order by md5(t::text))), %L) from %I.%I t', 'rows ' || n.nspname || '.' || c.relname || ' ', ' ', '', '-', n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'auth', 'storage') \gexec
select 'function ' || p.oid::regprocedure || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '-') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
select 'rule ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || md5(concat_ws('|', cmd, roles::text, qual, with_check)) from pg_policies;
select 'trigger ' || tgrelid::regclass || ' ' || md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal;
select 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || md5(translate(pg_get_constraintdef(oid), '() ', '')) from pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0;
select 'table ' || c.oid::regclass || ' protected=' || c.relrowsecurity || ' ' || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '-') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v');
SQL
}
fingerprint "$DATABASE_URL" > "$file.before"
start=$(date +%s); pg_dump -Fc "$DATABASE_URL" -f "$file.dump"; saved=$(date +%s)
q -c "drop database if exists $COPY" -c "create database $COPY" 2>/dev/null
pg_restore --exit-on-error -d "$COPY_URL" "$file.dump"; restored=$(date +%s)
fingerprint "$COPY_URL" > "$file.after"
[ "$(wc -l < "$file.before")" -gt 300 ] || { echo "FAIL: too little was compared"; exit 1; }
if ! diff "$file.before" "$file.after" > "$file.diff"; then echo "FAIL: the restored copy is different"; head -20 "$file.diff"; exit 1; fi
echo "PASS backup practice: $(wc -l < "$file.before") items identical (tables, functions, access rules, triggers, constraints). Backup $((saved - start))s, restore $((restored - saved))s, $(du -h "$file.dump" | cut -f1)."
