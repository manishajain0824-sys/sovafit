#!/usr/bin/env bash
# Tests for scripts/assert-not-production.sh. Run: bash scripts/guard/test/run.sh
set -uo pipefail
G=$(cd "$(dirname "$0")/../.." && pwd)/assert-not-production.sh
REF=$(tr -d '[:space:]' < "$(dirname "$G")/guard/production-ref.txt")
PASS=0; FAIL=0
# run NAME EXPECT(0|1) [env assignments and args after --]
run() {
  local name=$1 want=$2; shift 2
  local out rc
  out=$(env -i PATH="$PATH" "$@" 2>&1); rc=$?
  [ "$rc" -ne 0 ] && rc=1
  if [ "$rc" = "$want" ]; then PASS=$((PASS+1)); echo "  ok   $name"; else FAIL=$((FAIL+1)); echo "  FAIL $name (exit $rc, wanted $want): $out"; fi
}
for v in SUPABASE_URL NEXT_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_URL DATABASE_URL SUPABASE_DB_URL STAGING_SUPABASE_PROJECT_REF POSTGRES_URL SUPABASE_PROJECT_REF; do
  run "$v with production url refuses" 1 "$v=https://$REF.supabase.co" bash "$G"
  run "$v with production db host refuses" 1 "$v=postgresql://postgres:x@db.$REF.supabase.co:5432/postgres" bash "$G"
  run "$v with pooler user refuses" 1 "$v=postgres://postgres.$REF:x@aws-0-eu.pooler.supabase.com:6543/postgres" bash "$G"
  run "$v uppercase ref refuses" 1 "$v=https://$(echo "$REF" | tr a-z A-Z).supabase.co" bash "$G"
done
run "localhost passes" 0 SUPABASE_URL=http://127.0.0.1:54321 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres bash "$G"
run "staging passes" 0 SUPABASE_URL=https://ebyatnchismchxdlgjnl.supabase.co NEXT_PUBLIC_SUPABASE_URL=https://ebyatnchismchxdlgjnl.supabase.co bash "$G"
run "empty env passes" 0 bash "$G"
run "url arg production refuses" 1 bash "$G" "https://$REF.supabase.co"
run "url arg local passes" 0 bash "$G" http://127.0.0.1:54321
run "PRODUCTION_ named deploy config is not scanned" 0 "PRODUCTION_SUPABASE_REF=$REF" bash "$G"
run "unrelated var holding the ref is ignored" 0 "NOTE=$REF" bash "$G"
OUT=$(env -i PATH="$PATH" SUPABASE_URL="https://$REF.supabase.co" bash "$G" 2>&1)
if grep -qF "$REF" <<<"$OUT"; then FAIL=$((FAIL+1)); echo "  FAIL message must not echo the value"; else PASS=$((PASS+1)); echo "  ok   message does not echo the value"; fi
grep -q "SUPABASE_URL" <<<"$OUT" && { PASS=$((PASS+1)); echo "  ok   message names the variable"; } || { FAIL=$((FAIL+1)); echo "  FAIL message names the variable"; }
# Every write-capable entry point must call the guard (static check, so a new copy-paste can't silently drop it).
ROOT=$(cd "$(dirname "$G")/.." && pwd)
for f in apps/web/e2e/global-setup.ts apps/admin/e2e/global-setup.ts apps/web/playwright.staging.config.ts scripts/vitest.global-setup.ts \
  scripts/import-exercises.ts scripts/provision-coach.ts scripts/staging-fixtures.sh scripts/staging-demo.sh scripts/staging-shots.sh scripts/visual-tests.sh apps/mobile/scripts/e2e-helper.ts \
  apps/mobile/scripts/mobile-e2e.sh apps/mobile/scripts/run-e2e.sh apps/mobile/scripts/ci-sim-run.sh; do
  if grep -q "assert-not-production" "$ROOT/$f"; then PASS=$((PASS+1)); echo "  ok   guarded: $f"; else FAIL=$((FAIL+1)); echo "  FAIL not guarded: $f"; fi
done
# percent-encoded, PGUSER with a generic pooler host
HEXREF=$(printf %s "$REF" | od -An -v -tx1 | tr -s ' 
' '  ' | sed 's/^ *//; s/ *$//; s/ /%/g; s/^/%/')
run "percent-encoded ref refuses" 1 "SUPABASE_URL=https://$HEXREF.supabase.co" bash "$G"
run "percent-encoded host in arg refuses" 1 bash "$G" "postgresql://postgres:x@db.$HEXREF.supabase.co/postgres"
run "PGUSER postgres.<ref> with generic pooler host refuses" 1 "PGUSER=postgres.$REF" PGHOST=aws-0-eu-west-1.pooler.supabase.com bash "$G"
run "PGUSER postgres (no ref) passes" 0 PGUSER=postgres PGHOST=127.0.0.1 bash "$G"
# linked project: a throwaway copy of the script tree with supabase/.temp/project-ref pointing at production
T=$(mktemp -d); mkdir -p "$T/scripts/guard" "$T/supabase/.temp"
cp "$G" "$T/scripts/"; cp "$(dirname "$G")/guard/production-ref.txt" "$T/scripts/guard/"
echo "$REF" > "$T/supabase/.temp/project-ref"
run "linked production project refuses" 1 bash "$T/scripts/assert-not-production.sh"
echo ebyatnchismchxdlgjnl > "$T/supabase/.temp/project-ref"
run "linked staging project passes" 0 bash "$T/scripts/assert-not-production.sh"
rm -rf "$T"
# the one narrow production-smoke path: needs the flag AND the variable
run "smoke flag + PRODUCTION_SMOKE_TARGET=production allows" 0 PRODUCTION_SMOKE_TARGET=production "SUPABASE_URL=https://$REF.supabase.co" bash "$G" --production-smoke
run "smoke flag alone refuses" 1 "SUPABASE_URL=https://$REF.supabase.co" bash "$G" --production-smoke
run "smoke variable alone refuses (tests, seeds, db:reset)" 1 PRODUCTION_SMOKE_TARGET=production "SUPABASE_URL=https://$REF.supabase.co" bash "$G"
run "smoke variable + url arg refuses" 1 PRODUCTION_SMOKE_TARGET=production bash "$G" "https://$REF.supabase.co"
run "smoke variable other value refuses" 1 PRODUCTION_SMOKE_TARGET=staging "SUPABASE_URL=https://$REF.supabase.co" bash "$G" --production-smoke
for f in scripts/import-exercises.ts scripts/provision-coach.ts scripts/vitest.global-setup.ts apps/web/e2e/global-setup.ts apps/admin/e2e/global-setup.ts apps/mobile/scripts/e2e-helper.ts; do
  if grep -q -- "--production-smoke" "$ROOT/$f"; then FAIL=$((FAIL+1)); echo "  FAIL smoke flag must only be in the smoke config: $f"; else PASS=$((PASS+1)); echo "  ok   no smoke flag in $f"; fi
done
grep -q -- "--production-smoke" "$ROOT/apps/web/playwright.staging.config.ts" && { PASS=$((PASS+1)); echo "  ok   smoke config passes the flag"; } || { FAIL=$((FAIL+1)); echo "  FAIL smoke config passes the flag"; }
echo "guard tests: $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
