#!/usr/bin/env bash
# Runs the same database checks as GitHub (every migration + all SQL tests) in a throw-away Docker container,
# so a failing migration is found before it is pushed. Needs Docker; touches no Supabase project.
# Usage:  npm run test:sql
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
ROOT="$(pwd -W 2>/dev/null || pwd)"
NAME="ahc-sql-test-$$"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=test -e POSTGRES_DB=hub_test -v "$ROOT:/repo:ro" "${PG_IMAGE:-postgres:17}" >/dev/null
# The image restarts the server once while setting up; the TCP port only opens when it is really ready.
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d hub_test && break; sleep 1; done
docker exec -w /repo "$NAME" bash -c 'tr -d "\r" < tests/sql/ci_extension_stubs.sh | bash && mkdir -p /tmp/run/scripts && cp -r supabase tests /tmp/run/ && for f in test-sql backup-drill; do tr -d "\r" < scripts/$f.sh > /tmp/run/scripts/$f.sh; done && DATABASE_URL="postgres://postgres:test@127.0.0.1:5432/hub_test" bash /tmp/run/scripts/test-sql.sh'
