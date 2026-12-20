#!/usr/bin/env bash
# Usage: batch-plan.sh [--order] <pr> [<pr>...]   (--order: print only "<pr> <head-sha>" of ready non-risky PRs, planner order)
#        batch-plan.sh <pr> [<pr>...]        DRY RUN: which open PRs are ready, overlaps, merge order, batch groups.
#        batch-plan.sh --input <file.json>   Same report from saved PR data (used by tests).
# READ-ONLY: only `gh pr view` and `gh pr checks` (GET). It never merges, admin-merges, comments, labels,
# updates branches or calls a write API. Needs gh + jq. Exit 0 on a report, 2 on bad usage/gh failure.
# "Ready" = open, base main, required checks (all but review-record) green, Review-Record approve on the CURRENT head
# whose review-record check passed, no hold label. Risky (migration/auth/billing/security/owner-waiting) ships alone.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
R=${BATCH_REPO:-manishajain0824-sys/sovafit}
MODE=report; [ "${1:-}" = "--order" ] && { MODE=batch; shift; }
case "${1:-}" in -h|--help|"") sed -n 2,8p "$0" | sed 's/^# \{0,1\}//'; [ -z "${1:-}" ] && exit 2 || exit 0;; esac
# The review gate's risky list (single source: RISKY_RE in review-record-eval.sh, as build-batch.sh reads it). A path it
# calls risky is never reported as safe here, even when none of plan.jq's named reasons (migration, auth...) match.
RISKY_RE=$(sed -n "s/^RISKY_RE='\(.*\)'\$/\1/p" "$HERE/../review-record-eval.sh")
[ -n "$RISKY_RE" ] || { echo "batch-plan: cannot read RISKY_RE from review-record-eval.sh" >&2; exit 2; }
if [ "$1" = "--input" ]; then
  [ -f "${2:-}" ] || { echo "batch-plan: --input needs a file" >&2; exit 2; }
  jq -r --arg mode "$MODE" --arg risky "$RISKY_RE" -f "$HERE/plan.jq" "$2"; exit 0
fi
for pr in "$@"; do [[ "$pr" =~ ^[0-9]+$ ]] || { echo "batch-plan: PR must be a number: $pr" >&2; exit 2; }; done
data=()
for pr in "$@"; do
  v=$(gh pr view "$pr" -R "$R" --json number,title,state,isDraft,baseRefName,headRefOid,labels,files,comments) || { echo "batch-plan: gh pr view $pr failed" >&2; exit 2; }
  c=$(gh pr checks "$pr" -R "$R" --json name,bucket 2>/dev/null || true); [ -n "$c" ] || c='[]'
  data+=("$(jq -c --argjson c "$c" '.checks=$c' <<<"$v")")
done
printf '%s\n' "${data[@]}" | jq -s . | jq -r --arg mode "$MODE" --arg risky "$RISKY_RE" -f "$HERE/plan.jq"
