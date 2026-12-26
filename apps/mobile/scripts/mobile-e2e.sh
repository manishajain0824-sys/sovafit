#!/usr/bin/env bash
# The iPhone app's smoke suite (apps/mobile/.maestro/smoke/) on the iOS Simulator against the LOCAL Supabase stack.
#   pnpm mobile:e2e                      build if needed, run every smoke flow once
#   pnpm mobile:e2e --repeat 3           run the suite three times in a row (all must pass)
#   pnpm mobile:e2e --rebuild            prebuild + build the simulator Debug app again
#   pnpm mobile:e2e --clean              delete this checkout's build output (apps/mobile/ios/build) and stop
#   pnpm mobile:e2e smoke/sign-in.yaml   only the named flows (relative to apps/mobile/.maestro/)
# Env: MOBILE_E2E_DEVICE (default "iPhone 18 Pro"), MOBILE_E2E_APP (a ready Sovafit.app, skips the build),
#      MOBILE_E2E_KEEP_SIM=1 (leave the simulator booted), MOBILE_E2E_MIN_FREE_GB (default 8).
#      For a second run beside another one (each needs its own checkout, simulator and local Supabase stack):
#      E2E_METRO_PORT (default 8081), E2E_HELPER_PORT (54399), E2E_PROXY_PORT (54398), E2E_HEAVY_LOCK (default
#      /tmp/sovafit-heavy.lock; a second run that waited on the first one's lock would never be beside it), and
#      MOBILE_E2E_OWN_SIM=1 (another booted simulator is fine; it still stops when its own simulator is in use by
#      another run). Both runs need MOBILE_E2E_OWN_SIM=1 when the other one's simulator may already be on.
# Runbook: docs/runbooks/mobile-e2e.md.
#
# Safety: refuses any Supabase that isn't on 127.0.0.1/localhost (the app is bundled with a local relay address and
# the helpers refuse other hosts too). Heavy work (build, simulator, Metro, the run) holds /tmp/sovafit-heavy.lock
# (E2E_HEAVY_LOCK names another one);
# the flows, which reset the seed client's workouts, also hold their stack's lock (/tmp/sovafit-localdb.lock for the
# default stack; scripts/e2e-own.sh). One simulator at a time unless MOBILE_E2E_OWN_SIM=1: it stops if another one is
# booted, and shuts down the one it booted when done.
set -euo pipefail

MOBILE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$MOBILE/../.." && pwd)"
bash "$ROOT/scripts/assert-not-production.sh" || exit 1   # refuses production, before the lock wait
HEAVY_LOCK="${E2E_HEAVY_LOCK:-/tmp/sovafit-heavy.lock}"
DB_LOCK=/tmp/sovafit-localdb.lock
# shellcheck source=apps/mobile/scripts/e2e-own.sh
source "$MOBILE/scripts/e2e-own.sh"

if [ -z "${SOVAFIT_HEAVY_LOCK_HELD:-}" ]; then
  echo "Waiting for $HEAVY_LOCK (other heavy jobs on this Mac)…"
  SOVAFIT_HEAVY_LOCK_HELD=1 exec lockf -k "$HEAVY_LOCK" bash "$0" "$@"
fi

DEVICE="${MOBILE_E2E_DEVICE:-iPhone 18 Pro}"
MIN_FREE_GB="${MOBILE_E2E_MIN_FREE_GB:-8}"
DERIVED="$MOBILE/ios/build"
APP="${MOBILE_E2E_APP:-$DERIVED/Build/Products/Debug-iphonesimulator/Sovafit.app}"
BUNDLE_ID=app.sovafit.client
HELPER_PORT="${E2E_HELPER_PORT:-54399}"
PROXY_PORT="${E2E_PROXY_PORT:-54398}"
METRO_PORT="${E2E_METRO_PORT:-8081}"
OUT="$MOBILE/.maestro/out"
REPEAT=1
REBUILD=0
FLOWS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --repeat) REPEAT="$2"; shift 2 ;;
    --rebuild) REBUILD=1; shift ;;
    --clean)
      rm -rf "$DERIVED" "$OUT"
      echo "Removed $DERIVED and $OUT."
      exit 0 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) FLOWS+=("$1"); shift ;;
  esac
done
[ ${#FLOWS[@]} -gt 0 ] || FLOWS=(smoke/)

fail() { echo "error: $*" >&2; exit 1; }
free_gb() { df -g / | awk 'NR==2 {print $4}'; }
check_disk() {
  local gb; gb="$(free_gb)"
  [ "$gb" -ge "$MIN_FREE_GB" ] || fail "only ${gb} GB free on / (need ${MIN_FREE_GB}). Free space first (pnpm mobile:e2e --clean removes this checkout's build)."
}

# ---- Tools ----
check_disk
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export PATH="$JAVA_HOME/bin:$HOME/.maestro/bin:$PATH"
command -v maestro >/dev/null || fail "Maestro is not installed: curl -fsSL https://get.maestro.mobile.dev | bash (installs to ~/.maestro, no sudo)."
command -v xcrun >/dev/null || fail "Xcode is needed (xcrun not found)."
command -v supabase >/dev/null || fail "The Supabase CLI is needed."
cd "$ROOT"

# ---- Local Supabase (never a hosted project) ----
# (status exits non-zero when optional services are stopped; the helper reads it pipefail-safe and exits 3 if not up.)
if ! STACK_ENV=$("$MOBILE/scripts/local-supabase-env.sh"); then
  echo "Starting local Supabase…"
  lockf -k "$DB_LOCK" supabase start
  STACK_ENV=$("$MOBILE/scripts/local-supabase-env.sh") || fail "Local Supabase did not come up (no API_URL in supabase status)."
fi
eval "$STACK_ENV"
[ -n "${ANON_KEY:-}${PUBLISHABLE_KEY:-}" ] || fail "Local Supabase status gave no anon or publishable key; sign-in would fail."
case "$API_URL" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) fail "Supabase API_URL is not local ($API_URL); refusing." ;;
esac
SUPABASE_PORT="${API_URL##*:}"
DB_LOCK="$(e2e_db_lock "$SUPABASE_PORT")"

# ---- The simulator Debug build (native code only; the JS comes from Metro below) ----
if [ "$REBUILD" = 1 ] || [ ! -d "$APP" ]; then
  [ -z "${MOBILE_E2E_APP:-}" ] || fail "MOBILE_E2E_APP=$APP does not exist."
  echo "Building the simulator Debug app (first build takes a while)…"
  cd "$MOBILE"
  # Prebuild reads the env files; the native project holds no keys, but keep it on the local stack anyway.
  EXPO_NO_DOTENV=1 EXPO_PUBLIC_SUPABASE_URL="http://127.0.0.1:$PROXY_PORT" CI=1 \
    pnpm exec expo prebuild --platform ios --clean --no-install
  (cd ios && pod install)
  check_disk
  # Ad-hoc signed (no certificate): an unsigned build has no keychain entitlement, so the session store (SecureStore) throws
  # and sign-in shows "Something went wrong" (21 Dec 2026).
  xcodebuild -workspace ios/Sovafit.xcworkspace -scheme Sovafit -configuration Debug -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$DERIVED" \
    CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=NO COMPILER_INDEX_STORE_ENABLE=NO build >"$MOBILE/.expo-e2e-build.log" 2>&1 &
  BUILD_PID=$!
  # The build needs several GB: stop it (and delete what it wrote) rather than fill the disk.
  while kill -0 "$BUILD_PID" 2>/dev/null; do
    if [ "$(free_gb)" -lt "$MIN_FREE_GB" ]; then
      kill "$BUILD_PID" 2>/dev/null || true
      wait "$BUILD_PID" 2>/dev/null || true
      rm -rf "$MOBILE/ios"
      fail "free disk fell under ${MIN_FREE_GB} GB during the build; stopped it and removed apps/mobile/ios."
    fi
    sleep 5
  done
  wait "$BUILD_PID" || true
  grep -E '(error:|\*\* BUILD)' "$MOBILE/.expo-e2e-build.log" || true
  [ -d "$APP" ] || fail "the build did not produce $APP (log: apps/mobile/.expo-e2e-build.log)."
  # Only the app is needed: drop the intermediates (several GB).
  rm -rf "$DERIVED/Build/Intermediates.noindex" "$DERIVED/Index.noindex" "$DERIVED/Logs"
  cd "$ROOT"
fi

# ---- One simulator ----
BOOTED_OTHER="$(xcrun simctl list devices booted | grep -E '\(Booted\)' | grep -vF "$DEVICE (" || true)"
[ -z "$BOOTED_OTHER" ] || [ -n "${MOBILE_E2E_OWN_SIM:-}" ] || fail "another simulator is booted (one at a time on this Mac): $BOOTED_OTHER"
UDID="$(xcrun simctl list devices available | grep -F "    $DEVICE (" | head -1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
[ -n "$UDID" ] || fail "no simulator named \"$DEVICE\" (set MOBILE_E2E_DEVICE)."
PIDS=()
WE_BOOTED=0
CLAIMED=0
APP_COPY_DIR=""
cleanup() {
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done
  # A React Native DevTools window opened from this checkout's Metro (none should be: e2e-no-devtools.js). Only
  # ours: another chat's window runs from another checkout's path and is theirs to close.
  [ "$CLAIMED" = 0 ] || pkill -f "$ROOT/node_modules/.*debugger-shell/bin/react-native-devtools" 2>/dev/null || true
  if [ "$WE_BOOTED" = 1 ] && [ -z "${MOBILE_E2E_KEEP_SIM:-}" ]; then xcrun simctl shutdown "$UDID" 2>/dev/null || true; fi
  [ -z "$APP_COPY_DIR" ] || rm -rf "$APP_COPY_DIR"
  e2e_release_sim "$UDID"   # only ever this run's own claim
}
# Before the claim: whatever stops the run from here on, the simulator is given back.
trap cleanup EXIT
e2e_claim_sim "$UDID" || fail "the simulator \"$DEVICE\" is in use by another run on this Mac (one run per simulator). Its claim: $(e2e_claim_file "$UDID"), held by process $(cat "$(e2e_claim_file "$UDID")" 2>/dev/null || echo "?")."
CLAIMED=1
if ! xcrun simctl list devices booted | grep -q "$UDID"; then
  xcrun simctl boot "$UDID"
  WE_BOOTED=1
fi
xcrun simctl bootstatus "$UDID" -b >/dev/null

# A run on another Metro port installs its own copy of the app, told inside the app where its Metro is; the saved
# setting (RCT_jsLocation) cannot do that, every clearState wipes it (scripts/e2e-own.sh). An old setting is always
# removed: it would be asked first, and may name a port another run uses now.
if [ "$METRO_PORT" != 8081 ]; then APP_COPY_DIR="$(mktemp -d "${TMPDIR:-/tmp}/sovafit-e2e-app.XXXXXX")"; fi
INSTALL_APP="$(e2e_app_for_port "$APP" "$METRO_PORT" "$APP_COPY_DIR")" || fail "could not make this run's copy of the app for Metro port $METRO_PORT."
xcrun simctl install "$UDID" "$INSTALL_APP"
xcrun simctl spawn "$UDID" defaults delete "$BUNDLE_ID" RCT_jsLocation >/dev/null 2>&1 || true

# ---- Helper bridge + offline relay, then Metro bundling against the relay ----
if lsof -nP -iTCP:"$METRO_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  fail "port $METRO_PORT is in use (another Metro?). The Debug app loads its JS from there, so stop it first."
fi
for port in "$HELPER_PORT" "$PROXY_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then fail "port $port is in use."; fi
done
cd "$MOBILE"
# The helper works on this run's stack and simulator only: the stack's address is handed over (an inherited
# SUPABASE_URL would win otherwise), inherited keys are dropped so they come from that stack's own status, and a push
# goes to this simulator, not to "whichever is booted".
env -u SUPABASE_SERVICE_ROLE_KEY -u SUPABASE_ANON_KEY -u MAILPIT_URL \
  SUPABASE_URL="$API_URL" E2E_SIM_UDID="$UDID" E2E_PROXY_PORT="$PROXY_PORT" \
  pnpm exec tsx scripts/e2e-helper.ts serve "$HELPER_PORT" &
PIDS+=($!)
# The app's only env: the local stack through the relay. No .env files (a stray .env.local could hold another
# project or an analytics key), no analytics. e2e-no-devtools.js: a tap on the app's "Open debugger" bar must not
# open a React Native DevTools window on the Mac.
EXPO_NO_DOTENV=1 CI=1 \
  EXPO_PUBLIC_SUPABASE_URL="http://127.0.0.1:$PROXY_PORT" \
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${PUBLISHABLE_KEY:-}" \
  EXPO_PUBLIC_SUPABASE_ANON_KEY="${ANON_KEY:-}" \
  EXPO_PUBLIC_E2E=1 \
  NODE_OPTIONS="--require \"$MOBILE/scripts/e2e-no-devtools.js\"${NODE_OPTIONS:+ $NODE_OPTIONS}" \
  pnpm exec expo start --port "$METRO_PORT" --localhost >"$MOBILE/.expo-e2e-metro.log" 2>&1 &
PIDS+=($!)
cd "$ROOT"

wait_for() { # url, seconds
  for _ in $(seq 1 "$2"); do curl -fs -o /dev/null "$1" && return 0; sleep 1; done
  return 1
}
wait_for "http://127.0.0.1:$HELPER_PORT/health" 60 || fail "the helper bridge did not start."
wait_for "http://127.0.0.1:$PROXY_PORT/auth/v1/health" 30 || fail "the relay to local Supabase (port $SUPABASE_PORT) did not start."
wait_for "http://127.0.0.1:$METRO_PORT/status" 120 || fail "Metro did not start (see apps/mobile/.expo-e2e-metro.log)."
echo "Bundling the JS once before the flows…"
curl -fs -o /dev/null --max-time 600 \
  "http://127.0.0.1:$METRO_PORT/.expo/.virtual-metro-entry.bundle?platform=ios&dev=true&hot=false&lazy=true&transform.engine=hermes&transform.routerRoot=src%2Fapp" ||
  fail "Metro could not bundle the app (see apps/mobile/.expo-e2e-metro.log)."

# ---- The flows (they reset the seed client's workouts, so the shared local DB is locked meanwhile) ----
mkdir -p "$OUT"
cd "$MOBILE/.maestro"
STATUS=0
for i in $(seq 1 "$REPEAT"); do
  echo "== Run $i of $REPEAT =="
  if ! lockf -k "$DB_LOCK" maestro --device "$UDID" test \
      -e HELPER_URL="http://127.0.0.1:$HELPER_PORT" \
      --format junit --output "$OUT/report-$i.xml" --test-output-dir "$OUT/run-$i" \
      "${FLOWS[@]}"; then
    STATUS=1
    echo "Run $i failed (screenshots and logs: $OUT/run-$i)."
  fi
done
[ "$STATUS" = 0 ] && echo "All $REPEAT run(s) passed."
exit "$STATUS"
