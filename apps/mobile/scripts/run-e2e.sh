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
pnpm exec tsx scripts/e2e-helper.ts serve "$PORT" &
BRIDGE=$!
trap 'kill $BRIDGE 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
  curl -fs "http://127.0.0.1:$PORT/health" >/dev/null && break
  sleep 0.2
done
# E2E_SIM_UDID names the simulator when more than one is booted (Maestro and the helper's pushes then use that one).
# The flows reset the stack's seed client, so they hold that stack's lock like mobile-e2e.sh does
# (E2E_DB_LOCK_HELD=1 when the caller already holds it).
DEVICE_ARGS=()
if [ -n "${E2E_SIM_UDID:-}" ]; then DEVICE_ARGS=(--device "$E2E_SIM_UDID"); fi
RUN=(maestro ${DEVICE_ARGS[@]+"${DEVICE_ARGS[@]}"} test -e HELPER_URL="http://127.0.0.1:$PORT" "${@:-.maestro/}")
if [ -n "${E2E_DB_LOCK_HELD:-}" ] || ! command -v lockf >/dev/null 2>&1; then
  "${RUN[@]}"
else
  # shellcheck source=apps/mobile/scripts/e2e-own.sh
  source scripts/e2e-own.sh
  API_URL=""
  eval "$(scripts/local-supabase-env.sh 2>/dev/null | grep '^API_URL=' || true)"
  lockf -k "$(e2e_db_lock "${API_URL##*:}")" "${RUN[@]}"
fi
