#!/usr/bin/env bash
# Picks which web e2e specs (and how many shards) a PR needs. Reads changed paths on stdin, run from the repo root, prints
#   web_specs=all | <space separated spec paths relative to apps/web, e.g. e2e/sign-in.spec.ts>
#   web_shards=<JSON array of shard numbers>   (8 shards for "all", fewer for a small selection)
# Runs only after classify-changes.sh decided web=true on a PR; it narrows WITHIN the web shards, never widens.
# Fails closed: any path not recognised below, an empty list, --main (pushes to main) or a selection that ends up empty =
# all specs, all 8 shards. Recognised, and nothing else:
#   - docs, Claude config, isolated tooling, the mobile app, admin UI/e2e (no web spec can see them: apps never import each other)
#   - apps/web/e2e/visual/** (only the visual job runs them)
#   - a top-level web spec file apps/web/e2e/<name>.spec.ts that exists: that spec
#   - a path under a LEAF feature in scripts/ci/web-feature-map.tsv (proved by check-web-feature-map.mjs): its specs
# Whenever anything is selected the smoke set below always runs too. Policy: docs/runbooks/ci.md.
set -u
set -f   # no pathname expansion: the map's globs are case patterns, not files to list
here="$(cd "$(dirname "$0")" && pwd)"
SMOKE="sign-in.spec.ts clients.spec.ts titles.spec.ts ui-audit.spec.ts style-order.spec.ts security-headers.spec.ts"
PER_SHARD=140   # about the tests one shard ran (1100 tests over 8 shards); only sizes the matrix, never filters tests
main=false; [ "${1:-}" = "--main" ] && main=true
map="${WEB_FEATURE_MAP:-$here/web-feature-map.tsv}"
e2e_dir="${WEB_E2E_DIR:-apps/web/e2e}"
every() { printf 'web_specs=all\nweb_shards=[1,2,3,4,5,6,7,8]\n'; exit 0; }
[ "$main" = true ] && every
sel=""; seen=0
add() { case " $sel " in *" $1 "*) ;; *) sel="$sel $1" ;; esac; }
while IFS= read -r f || [ -n "$f" ]; do
  [ -n "$f" ] || continue
  seen=1
  case "$f" in /* | *..* | *\\* | :* ) every ;; esac
  case "$f" in
    docs/* | *.md | .claude/* | .worktreeinclude) continue ;;
    scripts/review-bot/* | scripts/batch/* | scripts/sessions/* | scripts/review-record-eval.sh | scripts/review-record-eval.unit.test.ts) continue ;;
    apps/mobile/* | apps/admin/src/components/* | apps/admin/src/app/* | apps/admin/e2e/*) continue ;;
    apps/web/e2e/visual/*) continue ;;
    apps/web/e2e/*/*) every ;;
    apps/web/e2e/*.spec.ts)
      name="${f#apps/web/e2e/}"
      case "$name" in *[!A-Za-z0-9._-]*) every ;; esac   # odd characters: never put them in a command line
      # a deleted spec cannot run and affects nothing else; a spec that exists is run
      [ -f "$e2e_dir/$name" ] && add "$name"
      continue ;;
  esac
  hit=0
  while IFS="$(printf '\t')" read -r feat srcs routes specs; do
    case "$feat" in '' | '#'*) continue ;; esac
    for g in $srcs; do
      # shellcheck disable=SC2254
      case "$f" in $g) hit=1; for s in $specs; do add "$s"; done ;; esac
    done
  done < "$map"
  [ "$hit" = 1 ] || every
done
[ "$seen" = 1 ] || every
[ -n "$sel" ] || every
for s in $SMOKE; do add "$s"; done
list=""; tests=0
for s in $sel; do
  [ -f "$e2e_dir/$s" ] || every
  list="$list e2e/$s"
  tests=$((tests + $(grep -cE '^\s*test(\.[a-z]+)?\(' "$e2e_dir/$s")))
done
set +f; total=0; for f in "$e2e_dir"/*.spec.ts; do total=$((total + $(grep -cE '^\s*test(\.[a-z]+)?\(' "$f"))); done
# a selection that is most of the suite is the suite
[ $((tests * 2)) -lt "$total" ] || every
n=$(( (tests + PER_SHARD - 1) / PER_SHARD )); [ "$n" -ge 1 ] || n=1; [ "$n" -le 8 ] || n=8
shards="1"; i=2; while [ "$i" -le "$n" ]; do shards="$shards,$i"; i=$((i + 1)); done; shards="[$shards]"
printf 'web_specs=%s\nweb_shards=%s\n' "${list# }" "$shards"
