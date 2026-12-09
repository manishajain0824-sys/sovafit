#!/usr/bin/env bash
# Tests for classify-changes.sh. Run: bash scripts/ci/test-classify-changes.sh
set -u
here="$(cd "$(dirname "$0")" && pwd)"
fail=0
# expect "<name>" "<files, one per line>" "<expected: full db deploy>"
expect() {
  local name="$1" files="$2" want="$3" out got
  out="$(printf '%s' "$files" | bash "$here/classify-changes.sh")"
  got="full=$(sed -n 's/^full=//p' <<<"$out") db=$(sed -n 's/^db=//p' <<<"$out") deploy=$(sed -n 's/^deploy=//p' <<<"$out")"
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name: got [$got] want [$want]"; fail=1; fi
}
expect "empty list fails closed"      ""                                   "full=true db=true deploy=true"
expect "docs only"                    $'docs/a.md\nREADME.md'              "full=false db=false deploy=false"
expect "claude config only"           $'.claude/agents/x.md\n.worktreeinclude' "full=false db=false deploy=false"
expect "mobile only"                  $'apps/mobile/src/a.ts'              "full=false db=false deploy=false"
expect "mobile + docs"                $'apps/mobile/a.ts\ndocs/x.md'       "full=false db=false deploy=false"
expect "web app"                      $'apps/web/src/a.ts'                 "full=true db=false deploy=true"
expect "admin app"                    $'apps/admin/src/a.ts'               "full=true db=false deploy=true"
expect "shared package"               $'packages/shared/src/a.ts'          "full=true db=true deploy=true"
expect "migration"                    $'supabase/migrations/1_x.sql'       "full=true db=true deploy=true"
expect "edge function"                $'supabase/functions/a/index.ts'     "full=true db=true deploy=true"
expect "workflow"                     $'.github/workflows/ci.yml'          "full=true db=true deploy=true"
expect "scripts dir"                  $'scripts/ci/x.sh'                   "full=true db=true deploy=true"
expect "lockfile"                     $'pnpm-lock.yaml'                    "full=true db=true deploy=true"
expect "root config"                  $'turbo.json'                        "full=true db=true deploy=true"
expect "unknown path"                 $'weird/thing.bin'                   "full=true db=true deploy=true"
expect "mixed docs + web"             $'docs/a.md\napps/web/a.ts'          "full=true db=false deploy=true"
expect "mixed mobile + migration"     $'apps/mobile/a.ts\nsupabase/migrations/1.sql' "full=true db=true deploy=true"
expect "md inside web is still code"  $'apps/web/README.md'                "full=false db=false deploy=false"
expect "mobile *.md"                  $'apps/mobile/README.md'             "full=false db=false deploy=false"
expect "path with .. is not trusted"  $'docs/../supabase/a.sql'            "full=true db=true deploy=true"
expect "claude lookalike"             $'.claudex/a.ts'                     "full=true db=true deploy=true"
expect "docs lookalike"               $'docsx/a.ts'                        "full=true db=true deploy=true"
# main pushes keep the old behavior: mobile and web still run e2e + db; only docs/.claude skip.
m() { local out; out="$(printf '%s' "$2" | bash "$here/classify-changes.sh" --main | tr '\n' ' ')"
  if [ "$out" = "$3 " ]; then echo "ok   $1"; else echo "FAIL $1: got [$out] want [$3]"; fail=1; fi; }
m "main: mobile runs everything but no deploy" $'apps/mobile/a.ts' "full=true db=true deploy=false"
m "main: web also runs db"  $'apps/web/a.ts'  "full=true db=true deploy=true"
m "main: docs still skip"   $'docs/a.md'      "full=false db=false deploy=false"
exit $fail
