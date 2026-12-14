#!/usr/bin/env bash
# Read-only: says whether a PR touches a "risky path" and so needs a Review-Record with scope=full or scope=security
# from Opus (docs/runbooks/review-records.md), and lists the files that matched.
#   scripts/review-needs-full.sh <pr-number>      (run inside the repo; fetches origin/main and refs/pull/<n>/head)
# The path rule is RISKY_RE as written on origin/main in scripts/review-record-eval.sh: read from there, never copied
# and never from the working tree. The file list is the same three-dot diff the check uses (no rename guessing, so a
# file renamed out of a risky path still counts, no 100-file API cap, no quoted names).
set -euo pipefail
[ $# -eq 1 ] && [[ $1 =~ ^[0-9]+$ ]] || { echo "usage: $0 <pr-number>" >&2; exit 2; }
pr=$1 base=${MAIN_REF:-origin/main} ref=refs/pull/$1/head
git fetch -q origin main "+$ref:$ref"
src=$(git show "$base:scripts/review-record-eval.sh")
re="^RISKY_RE='(.*)'\$"
risky=
while IFS= read -r l; do
  if [[ $l =~ $re ]]; then risky=${BASH_REMATCH[1]}; break; fi
done <<< "$src"
[ -n "$risky" ] || { echo "RISKY_RE not found in $base:scripts/review-record-eval.sh" >&2; exit 1; }
mb=$(git merge-base "$base" "$ref")
files=$(git -c core.quotePath=false diff --no-renames --name-only "$mb" "$ref")
matched=$(printf '%s\n' "$files" | { grep -iE "$risky" || true; } | sort -u)
if [ -n "$matched" ]; then
  echo "PR #$pr NEEDS a full review: Review-Record scope=full or scope=security from Opus. Risky files:"
  printf '%s\n' "$matched" | sed 's/^/  /'
else
  echo "PR #$pr touches no risky path: a normal Review-Record (any scope) is enough."
fi
