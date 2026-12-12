#!/usr/bin/env bash
# Offline replay of the CI selection (classify-changes.sh) over saved PR file lists. Read-only; makes no network calls.
# Usage: scripts/ci/replay-selection.sh <dir with <pr>.txt file lists> <list.json from `gh pr list --json number,title`> [old-classifier.sh]
# The file lists come from `gh api --paginate repos/{owner}/{repo}/pulls/<n>/files` (filename + previous_filename).
# Prints a markdown table: new selection, old selection (if old-classifier.sh is given: the classifier before feature
# selection) and a coverage check made independently of the classifier: a skipped suite is flagged when a changed path is
# one that suite exercises (web shards: apps/web, packages/**, supabase/**, root config; admin e2e: apps/admin, same;
# db: supabase/**, packages/shared, scripts/** other than isolated tooling, workflows, root config).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
dir="${1:?dir}"; list="${2:?list.json}"; old="${3:-}"
flag=0
echo '| PR | Title | Files | web | admin | visual | db | Old e2e/db | Flag |'
echo '|---|---|---|---|---|---|---|---|---|'
for n in $(jq -r '.[].number' "$list" | sort -rn); do
  f="$dir/$n.txt"; [ -s "$f" ] || continue
  title="$(jq -r --argjson n "$n" '.[] | select(.number==$n) | .title' "$list" | cut -c1-60 | tr '|' '/')"
  out="$(bash "$here/classify-changes.sh" < "$f")"
  g() { sed -n "s/^$1=//p" <<<"$out"; }
  o="-"; if [ -n "$old" ]; then oo="$(bash "$old" < "$f")"; o="e2e=$(sed -n 's/^full=//p' <<<"$oo") db=$(sed -n 's/^db=//p' <<<"$oo")"; fi
  note=""
  sk() { [ "$(g "$1")" = false ]; }
  shared_re='^(packages/|supabase/|\.github/|package\.json$|pnpm-|turbo\.json$|scripts/(ci|check|sync|ci-|reload|validate)|:)'
  if sk web && grep -Eq "^apps/web/|$shared_re" "$f"; then note="$note web-skipped-but-web-or-shared-changed;"; fi
  if sk admin && grep -Eq "^apps/admin/|$shared_re" "$f"; then note="$note admin-skipped-but-admin-or-shared-changed;"; fi
  if sk visual && grep -Eq "^apps/(web|admin)/|$shared_re" "$f"; then note="$note visual-skipped;"; fi
  if sk db && grep -Eq "^(supabase/|packages/shared/|\.github/|scripts/(ci|check|sync|ci-|reload|validate))|^(package\.json|pnpm-|turbo\.json)" "$f"; then note="$note db-skipped-but-db-input-changed;"; fi
  [ -z "$note" ] || flag=1
  echo "| #$n | $title | $(wc -l < "$f" | tr -d ' ') | $(g web) | $(g admin) | $(g visual) | $(g db) | $o | ${note:-ok} |"
done
exit $flag
