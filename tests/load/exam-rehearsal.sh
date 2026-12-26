#!/usr/bin/env bash
# Exam-day rehearsal of the database on a throw-away copy: many candidates start together, keep saving, and submit together.
# Uses invented candidates only. It never touches the live project: it runs against the local database named in $DB, which must
# already hold every migration (scripts/test-sql-docker.sh shows how one is made). It measures the database only, not the
# internet connection, the server functions or the hosting plan; tests/load/exam-5000-concurrency.js covers those on staging.
# Usage: DB=work CANDIDATES=500 CLIENTS=40 SECONDS_SAVING=20 bash tests/load/exam-rehearsal.sh
set -euo pipefail
DB=${DB:?Name the local throw-away database}; N=${CANDIDATES:-500}; C=${CLIENTS:-40}; T=${SECONDS_SAVING:-20}
export PGHOST=127.0.0.1 PGUSER=${PGUSER:-postgres} PGDATABASE=$DB PGOPTIONS='-c client_min_messages=warning'; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
psql -q -v ON_ERROR_STOP=1 -v n="$N" <<'SQL'
delete from public.portal_exams where title = 'Rehearsal'; delete from public.portal_question_bank where course_code = 'REH-1';
insert into public.courses(code, name, category, fee_ngn) values ('REH-1','Rehearsal','Rehearsal',1000) on conflict do nothing;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-00000000e4eb','staff@rehearsal.test') on conflict do nothing;
insert into public.portal_exams(id, created_by, title, course_code, duration_minutes, draw) values ('00000000-0000-4000-8000-00000000e4ea','00000000-0000-4000-8000-00000000e4eb','Rehearsal','REH-1',120,'[{"topic":"A","count":20},{"topic":"B","count":20}]');
insert into public.portal_exam_questions(exam_id, kind, prompt, options, correct, marks, position, topic)
  select '00000000-0000-4000-8000-00000000e4ea', 'single', 'Question ' || i || repeat(' text', 30), '["Option one","Option two","Option three","Option four"]', '[1]', 1, i, case when i % 2 = 0 then 'A' else 'B' end from generate_series(1, 120) i;
insert into public.portal_exam_candidates(exam_id, full_name, email, candidate_ref) select '00000000-0000-4000-8000-00000000e4ea', 'Candidate ' || i, 'r' || i || '@rehearsal.test', 'REH-' || i from generate_series(1, :n) i;
select set_config('ahct.portal_exam_status', 'on', false); update public.portal_exams set status = 'published', published_at = now() where title = 'Rehearsal';
drop sequence if exists public.reh_start, public.reh_end; create sequence public.reh_start; create sequence public.reh_end; analyze;
SQL
cat > "$W/start.sql" <<'SQL'
select nextval('reh_start') as i \gset
select count(*) from (select public.check_rate_limit('reh-login:' || :i, 20, 900)) x;
select length(public.portal_exam_start('r' || :i || '@rehearsal.test', 'REH-' || :i, '00000000-0000-4000-8000-00000000e4ea', lpad(:i::text, 64, '0'), null, null)::text);
SQL
cat > "$W/save.sql" <<SQL
\set i random(1, $N)
\set k random(1, 40)
select public.check_rate_limit('reh-save:' || :i, 100000, 3600);
select public.portal_exam_save(lpad(:i::text, 64, '0'), (select coalesce(jsonb_object_agg(q, 1), '{}') from (select jsonb_array_elements_text(question_order) q from public.portal_exam_attempts where session_hash = lpad(:i::text, 64, '0') limit :k) z), (extract(epoch from clock_timestamp()) * 1000)::bigint, '{"at":1}');
SQL
cat > "$W/end.sql" <<'SQL'
select nextval('reh_end') as i \gset
select public.portal_exam_submit(lpad(:i::text, 64, '0'), (select answers from public.portal_exam_attempts where session_hash = lpad(:i::text, 64, '0')), false);
SQL
run() { # name, script, pgbench options
  local name=$1 file=$2; shift 2; (cd "$W" && rm -f log.* && pgbench -n -c "$C" -j 4 -f "$file" -l --log-prefix=log "$@" > out.txt 2> err.txt) || { cat "$W/err.txt" | head -5; exit 1; }
  local bad; bad=$(grep -c "ERROR" "$W/err.txt" || true)
  cat "$W"/log.* | awk '{print $3/1000}' | sort -n | awk -v n="$name" -v bad="$bad" -v t="$(grep -o 'tps = [0-9.]*' "$W/out.txt" | grep -o '[0-9.]*')" '{a[NR]=$1} END {printf "%-8s %6d done, %5.0f a second, half within %4.0f ms, 95 in 100 within %4.0f ms, slowest %5.0f ms, errors %s\n", n, NR, t, a[int((NR+1)/2)], a[int(NR*0.95)], a[NR], bad}'
}
echo "$N candidates, $C at the very same moment"
run start "$W/start.sql" -t $((N / C)); run save "$W/save.sql" -T "$T"; run submit "$W/end.sql" -t $((N / C))
psql -At <<'SQL'
select 'started ' || count(*) || ', submitted ' || count(*) filter (where status = 'submitted') || ', with 40 questions ' || count(*) filter (where jsonb_array_length(question_order) = 40) || ', marked correctly ' || count(*) filter (where final_score = (select count(*) from jsonb_object_keys(answers)) and max_score = 40) from public.portal_exam_attempts where exam_id = '00000000-0000-4000-8000-00000000e4ea';
select 'hall list for everyone: ' || round(extract(epoch from (clock_timestamp() - s)) * 1000) || ' ms' from (select clock_timestamp() s) a, lateral (select count(*) from public.portal_exam_candidates c join public.portal_exam_attempts x on x.candidate_id = c.id, lateral (select count(*) from jsonb_array_elements_text(x.question_order) q where public.portal_exam_answered(x.answers->q)) z where c.exam_id = '00000000-0000-4000-8000-00000000e4ea') b;
delete from public.portal_exam_attempts where exam_id = '00000000-0000-4000-8000-00000000e4ea'; delete from public.portal_exams where title = 'Rehearsal'; delete from public.courses where code = 'REH-1'; delete from auth.users where email = 'staff@rehearsal.test'; drop sequence public.reh_start, public.reh_end;
SQL
