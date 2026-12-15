#!/usr/bin/env bash
# Synthetic data only. Requires the disposable REP CI database and its integration fixture.
set -euo pipefail
umask 077
test "${GITHUB_ACTIONS:-}" = true
test -s "$RESTORE_FIXTURE"
work=$(mktemp -d "$RUNNER_TEMP/rep-check.XXXXXXXX")
cleanup() {
  if [[ -n ${api:-} ]]; then kill "$api" || true; fi
  if [[ -n ${proxy:-} ]]; then docker rm -fv "$proxy" >/dev/null || true; fi
  if [[ -n ${db:-} ]]; then docker rm -fv "$db" >/dev/null || true; fi
  rm -f -- "$RESTORE_FIXTURE"
  rm -rf -- "$work"
}
trap cleanup EXIT
# Use the same major version for both servers and all client utilities.
pg_tool() {
  docker run --rm --network host --user "$(id -u):$(id -g)" -v "$work:$work" \
    -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE postgres:16-alpine "$@"
}
pg_dump() { pg_tool pg_dump "$@"; }
pg_restore() { pg_tool pg_restore "$@"; }
createdb() { pg_tool createdb "$@"; }
pg_isready() { pg_tool pg_isready "$@"; }
export work
export -f pg_tool pg_dump pg_restore createdb
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=rep PGPASSWORD=rep_ci PGDATABASE=rep
bash deploy/backup.sh "$work/backup"
db=$(docker run -d -p 127.0.0.1:55432:5432 -e POSTGRES_USER=rep -e POSTGRES_PASSWORD=rep_ci postgres:16-alpine)
export PGPORT=55432 PGDATABASE=rep_restore_ci FILES_DIR="$work/files"
for i in {1..30}; do pg_isready -q -d postgres && break; sleep 1; done
bash deploy/restore.sh "$work/backup"
export DATABASE_URL="postgresql://rep:rep_ci@127.0.0.1:55432/rep_restore_ci"
unset RESEND_API_KEY MAIL_FROM AI_API_KEY WHITEBOARD_ENABLED LOCAL_MAILPIT
export NODE_ENV=production WEB_ORIGIN=https://localhost:8443 PORT=3400 REP_RESTORE_CHECK=1
node apps/api/dist/main.js > "$work/api.log" 2>&1 &
api=$!
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3400/api/health >/dev/null
proxy=$(docker run -d --network host -e REP_SITE=localhost:8443 -e REP_PORT=3400 -e REP_DIST=/srv \
  -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/apps/web/dist:/srv:ro" caddy:2-alpine)
for i in {1..20}; do
  if docker cp "$proxy:/data/caddy/pki/authorities/local/root.crt" "$work/root.crt" 2>/dev/null; then break; fi
  sleep 1
done
curl -fsS --cacert "$work/root.crt" --retry 6 --retry-all-errors --retry-delay 1 "$WEB_ORIGIN/api/health" | jq -e '.database == "up"'
export NODE_PATH="$RUNNER_TEMP/browser/node_modules"
node deploy/verify.cjs
# Keep the acceptance run offline for all optional integrations, including mail.
node deploy/acceptance.cjs
kill "$api"
wait "$api" || true
unset api
node apps/api/dist/main.js > "$work/restarted.log" 2>&1 &
api=$!
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:3400/api/health >/dev/null
node deploy/acceptance.cjs --after-restart
