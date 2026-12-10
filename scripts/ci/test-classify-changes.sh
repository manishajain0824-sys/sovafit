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
# sel "<name>" "<files>" "<web admin visual db deploy>" (PR mode, feature-level selection); selm = same with --main.
sel() { local got; got="$(printf '%s' "$2" | bash "$here/classify-changes.sh" ${4:+$4} | awk -F= '$1 != "full" { printf "%s%s", sep, $2; sep = " " }')"
  if [ "$got" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got [$got] want [$3]"; fail=1; fi; }
expect "empty list fails closed"      ""                                   "full=true db=true deploy=true"
expect "docs only"                    $'docs/a.md\nREADME.md'              "full=false db=false deploy=false"
expect "claude config only"           $'.claude/agents/x.md\n.worktreeinclude' "full=false db=false deploy=false"
expect "mobile only"                  $'apps/mobile/src/a.ts'              "full=false db=false deploy=false"
expect "mobile + docs"                $'apps/mobile/a.ts\ndocs/x.md'       "full=false db=false deploy=false"
expect "web UI"                       $'apps/web/src/components/a.tsx'     "full=true db=false deploy=true"
expect "admin UI"                     $'apps/admin/src/components/a.tsx'   "full=true db=false deploy=true"
expect "web unlisted src file"        $'apps/web/src/a.ts'                 "full=true db=true deploy=true"
expect "shared package"               $'packages/shared/src/a.ts'          "full=true db=true deploy=true"
expect "migration"                    $'supabase/migrations/1_x.sql'       "full=true db=true deploy=true"
expect "edge function"                $'supabase/functions/a/index.ts'     "full=true db=true deploy=true"
expect "workflow"                     $'.github/workflows/ci.yml'          "full=true db=true deploy=true"
expect "scripts ci dir"                  $'scripts/ci/x.sh'                   "full=true db=true deploy=true"
expect "lockfile"                     $'pnpm-lock.yaml'                    "full=true db=true deploy=true"
expect "root config"                  $'turbo.json'                        "full=true db=true deploy=true"
expect "unknown path"                 $'weird/thing.bin'                   "full=true db=true deploy=true"
expect "mixed docs + web"             $'docs/a.md\napps/web/src/components/a.ts' "full=true db=false deploy=true"
expect "mixed mobile + migration"     $'apps/mobile/a.ts\nsupabase/migrations/1.sql' "full=true db=true deploy=true"
expect "md inside web is still code"  $'apps/web/README.md'                "full=false db=false deploy=false"
expect "mobile *.md"                  $'apps/mobile/README.md'             "full=false db=false deploy=false"
expect "path with .. is not trusted"  $'docs/../supabase/a.sql'            "full=true db=true deploy=true"
expect "claude lookalike"             $'.claudex/a.ts'                     "full=true db=true deploy=true"
expect "docs lookalike"               $'docsx/a.ts'                        "full=true db=true deploy=true"
# Isolated dev tooling (allowlist) behaves like docs: `check` runs its own tests, the app suite skips.
expect "tooling: review-bot"          $'scripts/review-bot/a.ts'           "full=false db=false deploy=false"
expect "tooling: batch"               $'scripts/batch/run.sh'              "full=false db=false deploy=false"
expect "tooling: sessions"            $'scripts/sessions/x/y.sh'           "full=false db=false deploy=false"
expect "tooling: review-record-eval"  $'scripts/review-record-eval.sh\nscripts/review-record-eval.unit.test.ts' "full=false db=false deploy=false"
expect "tooling + docs"               $'scripts/batch/a.sh\ndocs/x.md'     "full=false db=false deploy=false"
expect "tooling rename = both paths"  $'scripts/batch/a.sh\nscripts/other/a.sh' "full=true db=true deploy=true"
expect "tooling renamed into ci"      $'scripts/batch/a.sh\nscripts/ci/a.sh' "full=true db=true deploy=true"
expect "tooling + web"                $'scripts/batch/a.sh\napps/web/src/components/a.ts' "full=true db=false deploy=true"
expect "tooling + package.json"       $'scripts/batch/a.sh\npackage.json'  "full=true db=true deploy=true"
expect "tooling + lockfile"           $'scripts/batch/a.sh\npnpm-lock.yaml' "full=true db=true deploy=true"
expect "tooling + pnpm-workspace"     $'scripts/batch/a.sh\npnpm-workspace.yaml' "full=true db=true deploy=true"
expect "tooling + turbo.json"         $'scripts/batch/a.sh\nturbo.json'    "full=true db=true deploy=true"
expect "tooling + workflow"           $'scripts/batch/a.sh\n.github/workflows/ci.yml' "full=true db=true deploy=true"
expect "tooling + supabase"           $'scripts/batch/a.sh\nsupabase/config.toml' "full=true db=true deploy=true"
expect "tooling + packages"           $'scripts/batch/a.sh\npackages/shared/a.ts' "full=true db=true deploy=true"
expect "tooling + middleware"         $'scripts/batch/a.sh\napps/web/src/middleware.ts' "full=true db=true deploy=true"
expect "scripts/ci is not tooling"    $'scripts/ci/classify-changes.sh'    "full=true db=true deploy=true"
expect "other scripts not tooling"    $'scripts/check-migrations.sh'       "full=true db=true deploy=true"
expect "tooling dir lookalike"        $'scripts/batchx/a.sh'               "full=true db=true deploy=true"
expect "review-record-eval other file"   $'scripts/review-record-eval.evil.sh' "full=true db=true deploy=true"
expect "review-record-eval nested"       $'scripts/review-record-eval.sh/x' "full=true db=true deploy=true"
expect "review-record-eval lookalike" $'scripts/review-record-evalx.sh'    "full=true db=true deploy=true"
expect "tooling path with .."         $'scripts/batch/../ci/a.sh'          "full=true db=true deploy=true"
expect "non-regular change marker"    $'scripts/batch/a.sh\n:non-regular-change' "full=true db=true deploy=true"
expect "non-regular marker on docs"   $'docs/a.md\n:non-regular-change'    "full=true db=true deploy=true"
# main pushes keep the old behavior: mobile and web still run e2e + db; only docs/.claude skip.
m() { local out; out="$(printf '%s' "$2" | bash "$here/classify-changes.sh" --main | grep -E '^(full|db|deploy)=' | tr '\n' ' ')"
  if [ "$out" = "$3 " ]; then echo "ok   $1"; else echo "FAIL $1: got [$out] want [$3]"; fail=1; fi; }
m "main: mobile runs everything but no deploy" $'apps/mobile/a.ts' "full=true db=true deploy=false"
m "main: web also runs db"  $'apps/web/src/components/a.ts'  "full=true db=true deploy=true"
m "main: tooling skips like docs" $'scripts/batch/a.sh' "full=false db=false deploy=false"
m "main: marker forces full"  $'docs/a.md\n:non-regular-change' "full=true db=true deploy=true"
m "main: docs still skip"   $'docs/a.md'      "full=false db=false deploy=false"
# Feature-level selection. Order: web admin visual db deploy.
sel "mobile only: nothing"            $'apps/mobile/a.ts'                  "false false false false false"
sel "docs only: nothing"              $'docs/a.md'                         "false false false false false"
sel "web component: web+visual"       $'apps/web/src/components/ui/a.tsx\napps/web/src/app/(coach)/clients/page.tsx' "true false true false true"
sel "web css module"                  $'apps/web/src/components/a.module.css' "true false true false true"
sel "web e2e spec only: no visual"    $'apps/web/e2e/a.spec.ts'            "true false false false true"
sel "web e2e helpers: web+visual"     $'apps/web/e2e/helpers.ts'           "true false true false true"
sel "web e2e spec + helpers"          $'apps/web/e2e/a.spec.ts\napps/web/e2e/helpers.ts' "true false true false true"
sel "web e2e fixtures dir"            $'apps/web/e2e/fixtures/a.json'      "true false true false true"
sel "web e2e quarantine list"         $'apps/web/e2e/quarantine.ts'        "true false true false true"
sel "visual spec only: visual job"    $'apps/web/e2e/visual/a.visual.ts'   "false false true false true"
sel "visual baseline png only"        $'apps/web/e2e/visual/__screenshots__/a.visual.ts/b.png' "false false true false true"
sel "visual + web spec"               $'apps/web/e2e/visual/a.visual.ts\napps/web/e2e/a.spec.ts' "true false true false true"
sel "nested spec-looking file"        $'apps/web/e2e/x/a.spec.ts'          "true false true false true"
sel "spec + sensitive: everything"    $'apps/web/e2e/a.spec.ts\napps/web/src/lib/a.ts' "true true true true true"
sel "web public asset"                $'apps/web/public/a.png'             "true false true false true"
sel "web marketing page"              $'apps/web/src/app/marketing/page.tsx' "true false true false true"
sel "admin component: admin+visual"   $'apps/admin/src/components/a.tsx'   "false true true false true"
sel "admin page"                      $'apps/admin/src/app/(admin)/page.tsx' "false true true false true"
sel "admin e2e spec only"             $'apps/admin/e2e/a.spec.ts'          "false true true false true"
sel "web + admin UI: both"            $'apps/web/src/components/a.tsx\napps/admin/src/components/b.tsx' "true true true false true"
sel "design-tokens: web+admin, no db" $'packages/design-tokens/a.ts'       "true true true false true"
sel "web UI + mobile"                 $'apps/web/src/components/a.tsx\napps/mobile/a.ts' "true false true false true"
sel "web UI + docs"                   $'apps/web/src/components/a.tsx\ndocs/a.md' "true false true false true"
# Sensitive paths and anything unlisted run everything, including db.
for p in apps/web/src/proxy.ts apps/web/src/proxy.test.ts apps/web/src/middleware.ts apps/web/src/lib/a.ts apps/web/src/lib/server/a.ts \
  apps/web/src/app/api/vouch/route.ts apps/web/src/app/auth/confirm/route.ts 'apps/web/src/app/(auth)/sign-in/page.tsx' \
  apps/web/src/app/invite/x.tsx apps/web/src/app/security/page.tsx apps/web/src/app/layout.tsx apps/web/src/worker/a.ts \
  apps/web/package.json apps/web/next.config.ts apps/web/worker.ts apps/web/wrangler.jsonc apps/web/scripts/a.sh apps/web/playwright.config.ts \
  apps/web/src/instrumentation.ts apps/web/e2e-staging/a.ts \
  apps/admin/src/proxy.ts apps/admin/src/lib/a.ts apps/admin/src/app/api/a.ts apps/admin/src/app/auth/a.ts apps/admin/src/app/sign-in/page.tsx \
  apps/admin/src/app/mfa/page.tsx apps/admin/src/app/layout.tsx apps/admin/package.json apps/admin/next.config.ts apps/admin/scripts/a.sh \
  packages/shared/a.ts supabase/migrations/1.sql supabase/config.toml package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json \
  .github/workflows/ci.yml .github/dependabot.yml scripts/ci/classify-changes.sh scripts/a.sh unknown/a.ts apps/other/a.ts; do
  sel "all-suite: $p" "$p" "true true true true true"
  sel "all-suite with web UI: $p" "$(printf 'apps/web/src/components/a.tsx\n%s' "$p")" "true true true true true"
done
sel "empty list: everything"          ""                                   "true true true true true"
sel "marker with web UI: everything"  $'apps/web/src/components/a.tsx\n:non-regular-change' "true true true true true"
sel "web UI path with .."             $'apps/web/src/components/../lib/a.ts' "true true true true true"
sel "lookalike apps/webx"             $'apps/webx/src/components/a.tsx'    "true true true true true"
sel "lookalike components dir"        $'apps/web/src/componentsx/a.tsx'    "true true true true true"
# --main: no feature selection, as before.
sel "main: web UI runs everything"    $'apps/web/src/components/a.tsx'     "true true true true true" --main
sel "main: admin UI runs everything"  $'apps/admin/src/components/a.tsx'   "true true true true true" --main
sel "main: mobile runs e2e + db, no deploy" $'apps/mobile/a.ts'            "true true true true false" --main
sel "main: design-tokens"             $'packages/design-tokens/a.ts'       "true true true true true" --main
sel "main: docs skip"                 $'docs/a.md'                         "false false false false false" --main
# full= is true exactly when any e2e job runs.
expect "full follows any e2e"         $'apps/admin/src/components/a.tsx'   "full=true db=false deploy=true"
exit $fail
