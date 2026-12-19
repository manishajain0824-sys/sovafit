#!/usr/bin/env bash
# Tests for batch-plan (fixture only, no network, no gh). Run: bash scripts/batch/test/run.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); B=$(cd "$HERE/.." && pwd)
command -v jq >/dev/null || { echo "missing jq"; exit 2; }
PASS=0; FAIL=0
has() { if grep -qF -- "$2" <<<"$OUT"; then PASS=$((PASS+1)); echo "  ok   $1"; else FAIL=$((FAIL+1)); echo "  FAIL $1 (missing: $2)"; fi; }
hasnt() { if grep -qF -- "$2" <<<"$OUT"; then FAIL=$((FAIL+1)); echo "  FAIL $1 (found: $2)"; else PASS=$((PASS+1)); echo "  ok   $1"; fi; }
OUT=$(bash "$B/batch-plan.sh" --input "$HERE/fixture.json")
has "dry-run banner" "DRY RUN"
has "ready: #1 #2 plain, #3 risky" "READY (3): #1, #2, #3 [RISKY: migration,security]"
has "stale record not ready" "#4 stale record: no Review-Record on current head"
has "red CI not ready" "CI failing: e2e"
has "hold label not ready" "labelled hold"
has "file overlap found" "#1 and #2: 1 shared: apps/web/a.ts"
has "migration clash flagged" "MIGRATION CLASH"
has "safe batch" "Batch A (ship together): #1 #2"
has "risky alone" "Alone 1: #3 (migration,security)"
has "order puts risky last" "3. #3 migration"
has "rebase impact" "merging #1 forces: #2"
# scoped record on a security path must not be ready
SC=$(jq '.[2].comments[0].body|=sub("scope=security";"scope=scoped")' "$HERE/fixture.json" | jq '.[2].files=[{"path":".github/workflows/x.yml"}]' )
echo "$SC" > "${TMPDIR:-/tmp}/bp-scoped.$$.json"; OUT=$(bash "$B/batch-plan.sh" --input "${TMPDIR:-/tmp}/bp-scoped.$$.json"); rm -f "${TMPDIR:-/tmp}/bp-scoped.$$.json"
has "scoped record on security path refused" "security paths need scope=full|security"
# a cancelled required check must NOT count as green (fail closed)
CX=$(jq '.[0].checks+=[{"name":"e2e","bucket":"cancel"}]' "$HERE/fixture.json"); echo "$CX" > "${TMPDIR:-/tmp}/bp-cancel.$$.json"
OUT=$(bash "$B/batch-plan.sh" --input "${TMPDIR:-/tmp}/bp-cancel.$$.json")
has "cancelled check: not ready" "#1 small ui: CI cancelled: e2e"
hasnt "cancelled check: not in batch A" "Batch A (ship together): #1"
OUT=$(bash "$B/batch-plan.sh" --order --input "${TMPDIR:-/tmp}/bp-cancel.$$.json"); rm -f "${TMPDIR:-/tmp}/bp-cancel.$$.json"
hasnt "cancelled check: not in --order" "aaaaaaaa"
OUT=$(bash "$B/batch-plan.sh" --order --input "$HERE/fixture.json")
has "--order lists #1 with head" "1 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
hasnt "--order omits risky #3" "3 "
# Auth risk is sign-in paths only: a workout "session" is not auth (session-logger false positive), the phone's auth
# session.tsx, (auth) routes, passwords and OTP are.
AUTHF="${TMPDIR:-/tmp}/bp-auth.$$.json"
jq '[.[0] as $t | {"11":"apps/web/src/app/(coach)/clients/[clientId]/log/[workoutId]/session-logger.tsx","12":"packages/shared/src/logs/coach-session.ts","13":"apps/mobile/src/lib/past-sessions.ts",
  "21":"apps/mobile/src/lib/session.tsx","22":"apps/mobile/src/app/(auth)/forgot-password.tsx","23":"apps/web/src/lib/otp-type.ts","24":"apps/web/src/lib/auth.ts","25":"packages/shared/src/auth/session-cookies.ts"}
  | to_entries[] | $t + {number: (.key|tonumber), files: [{path: .value}]}]' "$HERE/fixture.json" > "$AUTHF"
OUT=$(bash "$B/batch-plan.sh" --input "$AUTHF"); rm -f "$AUTHF"
for n in 11 12 13; do hasnt "workout session #$n not auth" "#$n [RISKY: auth]"; done
for n in 21 22 23 24 25; do has "sign-in path #$n is auth" "#$n [RISKY: auth]"; done
OUT=$(bash "$B/batch-plan.sh" 2>&1); has "no args = usage" "Usage"
OUT=$(bash "$B/batch-plan.sh" abc 2>&1); has "non-numeric PR refused" "PR must be a number"
# read-only guarantee: no write verbs anywhere in the scripts
OUT=$(grep -nE 'gh (pr (merge|comment|edit|review|close|ready)|api|issue|label)|--admin|-X (POST|PUT|PATCH|DELETE)|update-branch|post-review-records|lock\.sh' "$B/batch-plan.sh" "$B/plan.jq" | grep -v '^[^:]*:[0-9]*:#' )
hasnt "no write commands in code" ":"
OUT=$(bash "$HERE/build.sh" 2>&1); echo "$OUT" | tail -40; echo "$OUT" | grep -q "build-batch tests: .* 0 failed" || FAIL=$((FAIL+1))
OUT=$(bash "$HERE/members.sh" 2>&1); echo "$OUT" | tail -25; echo "$OUT" | grep -q "members tests: .* 0 failed" || FAIL=$((FAIL+1))
echo "batch-plan tests: $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
