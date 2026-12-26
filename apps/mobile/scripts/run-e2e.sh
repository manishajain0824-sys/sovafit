#!/usr/bin/env bash
# Runs the Maestro flows against the app installed on the booted iOS simulator.
# Starts the local helper bridge (service-role fixtures) for the duration of the run.
# Local only: needs `pnpm db:start` and the app installed (see README).
# Runs every flow in .maestro/ (including calendar.yaml, which also needs `pnpm import:exercises`),
# or only the flows passed as arguments.
set -euo pipefail
cd "$(dirname "$0")/.."
bash ../../scripts/assert-not-production.sh || exit 1   # refuses production
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:$PATH"
PORT="${E2E_HELPER_PORT:-54399}"
# shellcheck source=apps/mobile/scripts/e2e-own.sh
source scripts/e2e-own.sh
# One stack for everything here: the helper and the lock both follow `supabase status` of this checkout. An inherited
# SUPABASE_URL or key (a shell that worked on another stack) is not used.
API_URL=""
eval "$(scripts/local-supabase-env.sh 2>/dev/null | grep '^API_URL=' || true)"
[ -n "$API_URL" ] || { echo "run-e2e: local Supabase is not running here (pnpm db:start)." >&2; exit 1; }
# E2E_SIM_UDID names the simulator (Maestro and the helper's pushes then use that one). Without it "the booted one"
# must be one simulator.
DEVICE_ARGS=()
if [ -n "${E2E_SIM_UDID:-}" ]; then
  DEVICE_ARGS=(--device "$E2E_SIM_UDID")
elif [ "$(xcrun simctl list devices booted 2>/dev/null | grep -c '(Booted)' || true)" -gt 1 ]; then
  echo "run-e2e: more than one simulator is booted; set E2E_SIM_UDID to the one this run is for." >&2
  exit 1
fi
env -u SUPABASE_SERVICE_ROLE_KEY -u SUPABASE_ANON_KEY -u MAILPIT_URL SUPABASE_URL="$API_URL" \
  pnpm exec tsx scripts/e2e-helper.ts serve "$PORT" &
BRIDGE=$!
trap 'kill $BRIDGE 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  curl -fs "http://127.0.0.1:$PORT/health" >/dev/null && break
  sleep 0.2
done
# The flows reset the stack's seed client, so they hold that stack's lock like mobile-e2e.sh does. A caller that
# already holds it says so with the lock's path (E2E_DB_LOCK_HELD=<path>): waiting for it again would never end. Any
# other value, or another stack's lock, does not skip it.
RUN=(maestro ${DEVICE_ARGS[@]+"${DEVICE_ARGS[@]}"} test -e HELPER_URL="http://127.0.0.1:$PORT" "${@:-.maestro/}")
DB_LOCK="$(e2e_db_lock "${API_URL##*:}")"
if [ "${E2E_DB_LOCK_HELD:-}" = "$DB_LOCK" ] || ! command -v lockf >/dev/null 2>&1; then
  "${RUN[@]}"
else
  echo "run-e2e: taking $DB_LOCK (waits while another run uses this stack; if this command already runs under that lock, set E2E_DB_LOCK_HELD=$DB_LOCK)."
  lockf -k "$DB_LOCK" "${RUN[@]}"
fi
