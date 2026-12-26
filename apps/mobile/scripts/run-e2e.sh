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
# One simulator, and only this run on it: E2E_SIM_UDID names it, else it is the one that is booted. It is claimed like
# mobile-e2e.sh does (scripts/e2e-own.sh), so this run never drives a phone another run is in the middle of a test on.
if [ -n "${E2E_SIM_UDID:-}" ]; then
  UDID="$E2E_SIM_UDID"
else
  UDID="$(e2e_booted_udids)"
  case "$(printf '%s' "$UDID" | grep -c . || true)" in
    0) echo "run-e2e: no simulator is booted (boot the one with the app installed, or set E2E_SIM_UDID)." >&2; exit 1 ;;
    1) ;;
    *) echo "run-e2e: more than one simulator is booted; set E2E_SIM_UDID to the one this run is for." >&2; exit 1 ;;
  esac
fi
E2E_HELPER_PID=""
cleanup() {
  [ -z "$E2E_HELPER_PID" ] || kill "$E2E_HELPER_PID" 2>/dev/null || true
  e2e_release_sim "$UDID"   # only ever this run's own claim
}
# Before the claim: whatever stops the run from here on, the simulator is given back.
trap cleanup EXIT
e2e_claim_sim "$UDID" || {
  echo "run-e2e: the simulator $UDID is in use by another run on this Mac (one run per simulator). Its claim: $(e2e_claim_file "$UDID"), held by process $(cat "$(e2e_claim_file "$UDID")" 2>/dev/null || echo unknown)." >&2
  exit 1
}
# The helper: this run's own, on a port nobody has. A helper that is already there belongs to another run and to
# that run's database.
if e2e_port_busy "$PORT"; then
  echo "run-e2e: port $PORT is in use (another run's helper?). Give this run its own with E2E_HELPER_PORT." >&2
  exit 1
fi
e2e_start_helper "$PORT" "$API_URL" "$UDID"
e2e_wait_helper "$PORT" "${E2E_HELPER_WAIT_S:-10}" || { echo "run-e2e: the helper bridge did not start." >&2; exit 1; }
# The flows reset the stack's seed client, so they hold that stack's lock like mobile-e2e.sh does. A caller that
# already holds it says so with the lock's path (E2E_DB_LOCK_HELD=<path>): waiting for it again would never end. Any
# other value, or another stack's lock, does not skip it.
RUN=(maestro --device "$UDID" test -e HELPER_URL="http://127.0.0.1:$PORT" "${@:-.maestro/}")
DB_LOCK="$(e2e_db_lock "${API_URL##*:}")"
if [ "${E2E_DB_LOCK_HELD:-}" = "$DB_LOCK" ] || ! command -v lockf >/dev/null 2>&1; then
  "${RUN[@]}"
else
  echo "run-e2e: taking $DB_LOCK (waits while another run uses this stack; if this command already runs under that lock, set E2E_DB_LOCK_HELD=$DB_LOCK)."
  lockf -k "$DB_LOCK" "${RUN[@]}"
fi
