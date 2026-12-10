#!/usr/bin/env bash
# Offline replay of the web spec selection over saved PR file lists. Read-only, no network.
# Usage (from the repo root): scripts/ci/replay-web-specs.sh <dir with <pr>.txt file lists> <list.json from `gh pr list --json number,title`> [old-classify.sh]
# For each PR: the classifier decision now (and, with old-classify.sh, before this change), the web specs/shards selected, an
# independent safety check (does not use the selector: a narrowed selection is flagged unless EVERY changed path is one that
# can only reach the selected specs), and an estimated CI time before/after.
# Time model (measured on 6 recent PR runs, Dec 9): web shard = 180 s setup + 3.0 s per test it runs (8 shards ran ~590 s on
# average, slowest ~700 s); admin e2e 320 s; visual 315 s; db 235 s; check ~80 s. Wall time = the slowest parallel job.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root" || exit 1
dir="${1:?dir}"; list="${2:?list.json}"; old="${3:-}"
total=0; for f in apps/web/e2e/*.spec.ts; do total=$((total + $(grep -cE '^\s*test(\.[a-z]+)?\(' "$f"))); done
flag=0
echo "| PR | Title | Files | web specs | shards | admin | visual | db | Before: wall / runner min | After: wall / runner min | Flag |"
echo "|---|---|---|---|---|---|---|---|---|---|---|"
sw_b=0; sr_b=0; sw_a=0; sr_a=0; n=0
est() { # est <web:true|false> <admin> <visual> <db> <tests per shard> <shards>  -> "<wall> <runner>"
  awk -v w="$1" -v a="$2" -v v="$3" -v d="$4" -v t="$5" -v s="$6" 'BEGIN { wall = 80; run = 80
    if (w == "true") { sh = 180 + 3.0 * t; if (sh > wall) wall = sh; run += sh * s }
    if (a == "true") { if (320 > wall) wall = 320; run += 320 }
    if (v == "true") { if (315 > wall) wall = 315; run += 315 }
    if (d == "true") { if (235 > wall) wall = 235; run += 235 }
    printf "%d %d", wall, run }'; }
for pr in $(jq -r '.[].number' "$list" | sort -rn); do
  f="$dir/$pr.txt"; [ -s "$f" ] || continue
  title="$(jq -r --argjson n "$pr" '.[] | select(.number==$n) | .title' "$list" | cut -c1-48 | tr '|' '/')"
  c="$(bash "$here/classify-changes.sh" < "$f")"; g() { sed -n "s/^$1=//p" <<<"$c"; }
  s="$(bash "$here/select-web-specs.sh" < "$f")"
  specs="$(sed -n 's/^web_specs=//p' <<<"$s")"; shards="$(sed -n 's/^web_shards=//p' <<<"$s" | tr -cd ',' | wc -c | tr -d ' ')"; shards=$((shards + 1))
  if [ "$specs" = all ]; then tests=$total; else tests=0; for sp in $specs; do tests=$((tests + $(grep -cE '^\s*test(\.[a-z]+)?\(' "apps/web/$sp"))); done; fi
  # before: the classifier on main (web shards all 8, whole suite) when old-classify.sh is given, else this classifier without the spec narrowing
  if [ -n "$old" ]; then oc="$(bash "$old" < "$f")"; else oc="$c"; fi
  og() { sed -n "s/^$1=//p" <<<"$oc"; }
  b="$(est "$(og web)" "$(og admin)" "$(og visual)" "$(og db)" $((total / 8)) 8)"
  a="$(est "$(g web)" "$(g admin)" "$(g visual)" "$(g db)" $(( (tests + shards - 1) / shards )) "$shards")"
  note=""
  if [ "$(g web)" = true ] && [ "$specs" != all ]; then
    # independent check: every changed path must be one of the known-narrow kinds
    if grep -vE '^(docs/|\.claude/|\.worktreeinclude$|scripts/(review-bot|batch|sessions)/|scripts/review-record-eval|apps/mobile/|apps/admin/(src/components|src/app|e2e)/|apps/web/e2e/visual/|apps/web/e2e/[A-Za-z0-9._-]+\.spec\.ts$|apps/web/src/app/\(coach\)/meals/|apps/web/src/app/\(legal\)/|apps/web/src/app/marketing/(contact|features|gyms|pricing|privacy|refund|terms)/|apps/web/src/app/marketing/page\.tsx$)|\.md$' "$f" >/dev/null; then note="$note narrowed-with-unexpected-path;"; fi
    for sp in $(grep -E '^apps/web/e2e/[A-Za-z0-9._-]+\.spec\.ts$' "$f"); do
      [ -f "$sp" ] || continue
      case " $specs " in *" e2e/${sp##*/} "*) ;; *) note="$note changed-spec-not-selected:${sp##*/};" ;; esac
    done
  fi
  [ -z "$note" ] || flag=1
  set -- $b; bw=$1; br=$2; set -- $a; aw=$1; ar=$2
  sw_b=$((sw_b + bw)); sr_b=$((sr_b + br)); sw_a=$((sw_a + aw)); sr_a=$((sr_a + ar)); n=$((n + 1))
  sp_show="all"; [ "$specs" = all ] || sp_show="$(wc -w <<<"$specs" | tr -d ' ')/$(ls apps/web/e2e/*.spec.ts | wc -l | tr -d ' ')"
  [ "$(g web)" = true ] || sp_show="-"
  echo "| #$pr | $title | $(wc -l < "$f" | tr -d ' ') | $sp_show | $([ "$(g web)" = true ] && echo "$shards" || echo -) | $(g admin) | $(g visual) | $(g db) | $((bw / 60)) / $((br / 60)) | $((aw / 60)) / $((ar / 60)) | ${note:-ok} |"
done
echo
echo "PRs: $n. Total wall minutes before / after: $((sw_b / 60)) / $((sw_a / 60)). Total runner minutes before / after: $((sr_b / 60)) / $((sr_a / 60))."
exit $flag
