#!/usr/bin/env bash
# One simulator run for .github/workflows/ios-sim-staging.yml (docs/runbooks/ios-sim-cloud.md), on a GitHub macOS
# runner: boots (or creates) the named simulator, installs the staging Release app, records a video and the app's
# device log, runs the Maestro flow, then collects the expo-updates database, crash reports and Maestro output into
# OUT_DIR with secret values scrubbed from every text file.
# Usage: ci-sim-run.sh "<device name>" <path to Sovafit.app> <flow, relative to apps/mobile/.maestro> <out dir>
# Env (optional): MAESTRO_EMAIL, MAESTRO_PASSWORD (passed to the flow as EMAIL / PASSWORD and scrubbed from output).
# Not for the owner's Mac: it leaves the simulator running and assumes nothing else is using it.
set -uo pipefail

DEVICE="$1"
APP="$2"
FLOW="$3"
OUT="$4"
BUNDLE_ID=app.caltracker.client
MAESTRO_DIR="$(cd "$(dirname "$0")/../.maestro" && pwd)"

fail() { echo "::error::$*"; exit 1; }
bash "$(dirname "$0")/../../../scripts/assert-not-production.sh" || exit 1   # refuses production
mkdir -p "$OUT"
[ -d "$APP" ] || fail "No app at $APP"
[ -e "$MAESTRO_DIR/$FLOW" ] || fail "No flow apps/mobile/.maestro/$FLOW"

# ---- The simulator: an existing device with exactly this name on the newest iOS runtime, else a new one ----
RUNTIME="$(xcrun simctl list runtimes -j | node -e '
  const r = JSON.parse(require("fs").readFileSync(0)).runtimes.filter((x) => x.isAvailable && x.platform === "iOS");
  r.sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
  console.log(r.length ? r[r.length - 1].identifier : "");')"
[ -n "$RUNTIME" ] || fail "No iOS simulator runtime on this runner."
UDID="$(xcrun simctl list devices -j | DEVICE="$DEVICE" RUNTIME="$RUNTIME" node -e '
  const d = (JSON.parse(require("fs").readFileSync(0)).devices[process.env.RUNTIME] ?? []).find((x) => x.isAvailable && x.name === process.env.DEVICE);
  console.log(d ? d.udid : "");')"
if [ -z "$UDID" ]; then
  TYPE="$(xcrun simctl list devicetypes -j | DEVICE="$DEVICE" node -e '
    const t = JSON.parse(require("fs").readFileSync(0)).devicetypes.find((x) => x.name === process.env.DEVICE);
    console.log(t ? t.identifier : "");')"
  if [ -z "$TYPE" ]; then
    echo "Device types on this runner:"; xcrun simctl list devicetypes | grep -E 'iPhone|iPad'
    fail "No simulator device type named \"$DEVICE\" (names are listed above)."
  fi
  UDID="$(xcrun simctl create "ci-$DEVICE" "$TYPE" "$RUNTIME")" || fail "Could not create a \"$DEVICE\" simulator."
fi
echo "Device: $DEVICE ($UDID) on $RUNTIME"
{ echo "device=$DEVICE"; echo "udid=$UDID"; echo "runtime=$RUNTIME"; } > "$OUT/device.txt"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null || fail "The simulator did not boot."
xcrun simctl install "$UDID" "$APP" || fail "Could not install the app."

# ---- Evidence recorders (stopped at the end, even when the flow fails) ----
xcrun simctl spawn "$UDID" log stream --level debug --style compact --predicate 'process == "Sovafit"' > "$OUT/device.log" 2>&1 &
LOG_PID=$!
xcrun simctl io "$UDID" recordVideo --codec=h264 --force "$OUT/screen.mp4" > /dev/null 2>&1 &
VIDEO_PID=$!
sleep 2

# ---- The flow ----
ARGS=()
[ -n "${MAESTRO_EMAIL:-}" ] && ARGS+=(-e "EMAIL=$MAESTRO_EMAIL")
[ -n "${MAESTRO_PASSWORD:-}" ] && ARGS+=(-e "PASSWORD=$MAESTRO_PASSWORD")
cd "$MAESTRO_DIR" || fail "No .maestro folder"
maestro --device "$UDID" test "${ARGS[@]}" \
  --format junit --output "$OUT/report.xml" \
  --test-output-dir "$OUT/maestro" --debug-output "$OUT/maestro-debug" \
  "$FLOW"
STATUS=$?
# Older Maestro versions write takeScreenshot files next to the flows instead of the test output dir.
mkdir -p "$OUT/screenshots"
find "$MAESTRO_DIR" -maxdepth 3 -name '*.png' -exec mv {} "$OUT/screenshots/" \; 2>/dev/null || true

# ---- Stop recorders, collect the rest ----
kill -INT "$VIDEO_PID" 2>/dev/null; wait "$VIDEO_PID" 2>/dev/null
kill "$LOG_PID" 2>/dev/null; wait "$LOG_PID" 2>/dev/null
xcrun simctl io "$UDID" screenshot "$OUT/final.png" > /dev/null 2>&1 || true
DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null || true)"
if [ -n "$DATA" ]; then
  # Which update ran and whether expo-updates marked it good or failed (the crash drill's main evidence).
  for db in "$DATA"/Library/Application\ Support/.expo-internal/*.db; do
    [ -f "$db" ] || continue
    cp "$db" "$OUT/" || true
    sqlite3 -header "$db" 'SELECT id, commit_time, status, successful_launch_count, failed_launch_count, last_accessed FROM updates ORDER BY commit_time;' \
      > "$OUT/expo-updates-$(basename "$db" .db).txt" 2>&1 || true
  done
fi
mkdir -p "$OUT/crash-reports"
find "$HOME/Library/Logs/DiagnosticReports" -name 'Sovafit*' -newer "$APP" -exec cp {} "$OUT/crash-reports/" \; 2>/dev/null || true
grep -E 'expo-updates|ErrorRecovery|\[ota-drill\]|Unhandled JS Exception|isFatal|reportAppError' "$OUT/device.log" > "$OUT/device-ota-lines.log" 2>/dev/null || true

# The repo is public, so artifacts are too: no secret value may stay in any text file.
for v in "${MAESTRO_EMAIL:-}" "${MAESTRO_PASSWORD:-}"; do
  [ -n "$v" ] || continue
  grep -rlIF -- "$v" "$OUT" 2>/dev/null | while IFS= read -r f; do
    SCRUB="$v" perl -pi -e 's/\Q$ENV{SCRUB}\E/[redacted]/g' "$f"
  done
done

echo "Maestro exit status: $STATUS"
exit "$STATUS"
