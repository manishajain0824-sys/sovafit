#!/usr/bin/env bash
# Read-only: says whether a PR touches a "risky path" and so needs a Review-Record with scope=full or scope=security
# from Opus (docs/runbooks/review-records.md), and lists the files that matched.
#   scripts/review-needs-full.sh <pr-number>
# The path rule is RISKY_RE in scripts/review-record-eval.sh: read from that file here, never copied.
# GH=<cmd> overrides the gh binary (tests). Exits 0 whether or not the PR is risky; non-zero only on bad input.
set -euo pipefail
[ $# -eq 1 ] && [[ $1 =~ ^[0-9]+$ ]] || { echo "usage: $0 <pr-number>" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
line=$(grep -m1 '^RISKY_RE=' "$here/review-record-eval.sh") || { echo "RISKY_RE not found in review-record-eval.sh" >&2; exit 1; }
eval "$line" # one plain assignment from a file in this repo
files=$(${GH:-gh} pr view "$1" --json files --jq '.files[].path')
matched=$(printf '%s\n' "$files" | { grep -iE "$RISKY_RE" || true; } | sort -u)
if [ -n "$matched" ]; then
  echo "PR #$1 NEEDS a full review: Review-Record scope=full or scope=security from Opus. Risky files:"
  printf '%s\n' "$matched" | sed 's/^/  /'
else
  echo "PR #$1 touches no risky path: a normal Review-Record (any scope) is enough."
fi
