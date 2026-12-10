#!/usr/bin/env bash
# Tests for select-web-specs.sh and check-web-feature-map.mjs. Run from anywhere: bash scripts/ci/test-select-web-specs.sh
# The point: a change must never get a smaller selection than the tests that can see it need.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root" || exit 1
fail=0
run() { printf '%s' "$1" | bash "$here/select-web-specs.sh" ${2:+$2}; }
specs_of() { sed -n 's/^web_specs=//p' <<<"$1"; }
shards_of() { sed -n 's/^web_shards=//p' <<<"$1"; }
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1: $2"; fail=1; }
all() { # all "<name>" "<files>" [--main]: must be the whole suite
  local out; out="$(run "$2" ${3:-})"
  if [ "$(specs_of "$out")" = all ] && [ "$(shards_of "$out")" = "[1,2,3,4,5,6,7,8]" ]; then ok "all: $1"; else bad "all: $1" "got [$(specs_of "$out" | cut -c1-80)] $(shards_of "$out")"; fi; }
has() { # has "<name>" "<files>" "<spec that must be in the selection>"...
  local name="$1" files="$2" out; shift 2; out="$(run "$files")"
  for s in "$@"; do case " $(specs_of "$out") " in *" e2e/$s "*) ok "$name has $s" ;; *) bad "$name" "missing $s in [$(specs_of "$out" | cut -c1-120)]" ;; esac; done; }
smoke="sign-in.spec.ts clients.spec.ts titles.spec.ts ui-audit.spec.ts style-order.spec.ts security-headers.spec.ts"

# 1. Fail closed: everything outside the recognised paths runs the whole suite, alone or mixed with a recognised path.
unrec=(apps/web/src/components/ui/a.tsx 'apps/web/src/app/(coach)/clients/page.tsx' apps/web/src/components/site/shell.tsx apps/web/src/app/marketing/signup/page.tsx
  apps/web/src/app/marketing/actions.ts apps/web/src/app/marketing/layout.tsx apps/web/src/app/marketing/page.tsx apps/web/public/a.png apps/web/e2e/helpers.ts apps/web/e2e/global-setup.ts apps/web/e2e/auth.setup.ts
  apps/web/e2e/quarantine.ts apps/web/e2e/fixtures/a.json apps/web/e2e/x/a.spec.ts apps/web/playwright.config.ts apps/web/package.json apps/web/next.config.ts
  apps/web/src/proxy.ts apps/web/src/lib/a.ts apps/web/src/app/api/a/route.ts apps/web/src/app/auth/a.ts 'apps/web/src/app/(auth)/sign-in/page.tsx' apps/web/src/app/invite/a.tsx
  apps/web/src/app/security/page.tsx apps/web/src/app/layout.tsx apps/web/src/worker/a.ts 'apps/web/src/app/(coach)/subscription/page.tsx' 'apps/web/src/app/(coach)/layout.tsx'
  'apps/web/src/app/(coach)/profile/page.tsx' 'apps/web/src/app/(coach)/community/page.tsx' 'apps/web/src/app/(coach)/mealsx/page.tsx' 'apps/web/src/app/(coach)/meals-x/a.ts'
  apps/admin/src/lib/a.ts apps/admin/src/proxy.ts apps/admin/package.json packages/design-tokens/a.ts packages/shared/a.ts supabase/migrations/1.sql supabase/config.toml
  .github/workflows/ci.yml .github/workflows/e2e.yml pnpm-lock.yaml package.json turbo.json scripts/ci/select-web-specs.sh scripts/ci/web-feature-map.tsv scripts/a.sh unknown/a.ts
  /abs/path 'docs/../apps/web/src/lib/a.ts' ':non-regular-change' 'apps/web/e2e/a.spec.ts/../helpers.ts' apps/webx/a.ts)
for p in "${unrec[@]}"; do
  all "$p" "$p"
  all "meals + $p" "$(printf 'apps/web/src/app/(coach)/meals/page.tsx\n%s' "$p")"
  all "spec + $p" "$(printf 'apps/web/e2e/calendar.spec.ts\n%s' "$p")"
done
all "empty list" ""
all "only docs reached the selector: nothing to anchor a selection on" $'docs/a.md'
all "deleted spec only" $'apps/web/e2e/does-not-exist.spec.ts'
all "--main with a leaf feature" $'apps/web/src/app/(coach)/meals/page.tsx' --main
all "--main with a spec" $'apps/web/e2e/calendar.spec.ts' --main

# 2. A changed spec runs itself plus the smoke set, on one shard.
out="$(run $'apps/web/e2e/calendar.spec.ts')"
[ "$(shards_of "$out")" = "[1]" ] && ok "one spec: 1 shard" || bad "one spec: shards" "$(shards_of "$out")"
has "calendar spec" $'apps/web/e2e/calendar.spec.ts' calendar.spec.ts $smoke
has "renamed spec (both paths)" $'apps/web/e2e/old-name.spec.ts\napps/web/e2e/calendar.spec.ts' calendar.spec.ts $smoke
has "spec + docs + admin ui + mobile + visual" $'apps/web/e2e/calendar.spec.ts\ndocs/a.md\napps/admin/src/components/a.tsx\napps/mobile/a.ts\napps/web/e2e/visual/a.visual.ts' calendar.spec.ts $smoke
case "$(specs_of "$out")" in *e2e/home.spec.ts*) bad "one spec" "unrelated spec selected" ;; *) ok "one spec: unrelated specs not selected" ;; esac

# 3. Leaf features: every feature spec runs.
while IFS="$(printf '\t')" read -r feat srcs routes specs; do
  case "$feat" in '' | '#'*) continue ;; esac
  # shellcheck disable=SC2086
  has "feature $feat" "$(printf '%s' "$srcs" | tr ' ' '\n' | head -1 | sed 's#\*$#a.tsx#')" $specs $smoke
done < scripts/ci/web-feature-map.tsv
has "legal page" $'apps/web/src/app/(legal)/terms/page.tsx' legal.spec.ts public-site.spec.ts safe-area.spec.ts
has "meals page" $'apps/web/src/app/(coach)/meals/new/page.tsx' coach-meals.spec.ts iphone.spec.ts phone-dialogs.spec.ts search-box.spec.ts ui-audit.spec.ts

# 4. Property over the real repo: for EVERY spec file, changing it selects it; every selected file exists; no feature source is dropped.
for f in apps/web/e2e/*.spec.ts; do
  out="$(run "$f")"
  case " $(specs_of "$out") " in *" e2e/$(basename "$f") "*) ;; *) bad "property: $f" "own spec not selected" ;; esac
  for s in $(specs_of "$out"); do [ "$s" = all ] || [ -f "apps/web/$s" ] || bad "property: $f" "$s does not exist"; done
done
ok "property: every spec selects itself and only existing specs"
total=$(ls apps/web/e2e/*.spec.ts | wc -l | tr -d ' ')
out="$(run $'apps/web/e2e/calendar.spec.ts')"; n=$(wc -w <<<"$(specs_of "$out")")
[ "$n" -lt "$total" ] && ok "a one-spec change selects $n of $total specs" || bad "reduction" "selected $n of $total"

# 5. Shard sizing: grows with the selection, capped at 8; a big selection is the whole suite.
many=""; for f in $(ls apps/web/e2e/*.spec.ts | head -60); do many="$many$f"$'\n'; done
out="$(run "$many")"
[ "$(specs_of "$out")" = all ] && ok "most of the suite selected = all specs" || bad "big selection" "$(shards_of "$out")"
mid=""; for s in calendar phone-nav logs home messages workouts programs body-scans; do mid="$mid"$'apps/web/e2e/'"$s.spec.ts"$'\n'; done
out="$(run "$mid")"
[ "$(shards_of "$out")" = "[1,2]" ] && ok "8 mid-size specs: 2 shards" || bad "mid selection" "$(shards_of "$out")"

# 6. The feature map guard passes on the real repo and FAILS when the map is wrong.
node scripts/ci/check-web-feature-map.mjs >/dev/null 2>&1 && ok "feature map matches the code" || { bad "feature map" "check-web-feature-map.mjs fails on the real repo"; node scripts/ci/check-web-feature-map.mjs; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mk() { rm -rf "$T/r"; mkdir -p "$T/r/scripts/ci" "$T/r/apps/web/e2e" "$T/r/apps/web/src/app/(coach)/meals" "$T/r/apps/web/src/components"
  printf 'export const m = 1;\n' > "$T/r/apps/web/src/app/(coach)/meals/page.tsx"
  printf "test('x', async ({page}) => { await page.goto('/meals'); });\n" > "$T/r/apps/web/e2e/meals.spec.ts"
  printf "meals\tapps/web/src/app/(coach)/meals/*\tmeals\tmeals.spec.ts\n" > "$T/r/scripts/ci/web-feature-map.tsv"; }
g() { (cd "$T/r" && node "$root/scripts/ci/check-web-feature-map.mjs" >/dev/null 2>&1); }
mk; g && ok "guard: clean fixture passes" || bad "guard" "clean fixture fails"
mk; printf "import { m } from '@/app/(coach)/meals/page';\nexport const x = m;\n" > "$T/r/apps/web/src/components/other.tsx"
g && bad "guard" "an outside importer was not caught" || ok "guard: outside importer fails"
mk; printf "import { m } from '../app/(coach)/meals/page';\n" > "$T/r/apps/web/src/components/other.tsx"
g && bad "guard" "a relative outside importer was not caught" || ok "guard: relative outside importer fails"
mk; printf "export * from '@/app/(coach)/meals/page';\n" > "$T/r/apps/web/src/components/other.tsx"
g && bad "guard" "export-from importer was not caught" || ok "guard: export-from importer fails"
mk; printf "const m = await import('@/app/(coach)/meals/page');\n" > "$T/r/apps/web/src/components/other.tsx"
g && bad "guard" "dynamic importer was not caught" || ok "guard: dynamic import fails"
mk; printf "test('y', async ({page}) => { await page.goto('/meals/new'); });\n" > "$T/r/apps/web/e2e/other.spec.ts"
g && bad "guard" "a spec visiting the route but not listed was not caught" || ok "guard: unlisted spec visiting the route fails"
mk; printf "meals\tapps/web/src/app/(coach)/meals/*\tmeals\tgone.spec.ts\n" > "$T/r/scripts/ci/web-feature-map.tsv"
g && bad "guard" "a missing spec was not caught" || ok "guard: missing spec fails"
mk; mkdir -p "$T/r/apps/web/src/app/(coach)/meals/new"; printf 'x\n' > "$T/r/apps/web/src/app/(coach)/meals/new/page.tsx"
g && ok "guard: subdirectory of a listed route passes" || bad "guard" "subdir"
mk; printf "meals\tapps/web/src/app/(coach)/nothing/*\tmeals\tmeals.spec.ts\n" > "$T/r/scripts/ci/web-feature-map.tsv"
g && bad "guard" "a glob matching nothing was not caught" || ok "guard: empty glob fails"

# 7. Wiring: the workflows use these outputs, only on PRs, and keep the 8-shard default.
grep -q 'select-web-specs.sh' .github/workflows/ci.yml && ok "ci.yml runs the selector" || bad "wiring" "ci.yml does not run select-web-specs.sh"
grep -q "web_shards" .github/workflows/e2e.yml && grep -q "default: '\[1,2,3,4,5,6,7,8\]'" .github/workflows/e2e.yml && ok "e2e.yml defaults to 8 shards" || bad "wiring" "e2e.yml shards input or default missing"
exit $fail
