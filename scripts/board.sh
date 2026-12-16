#!/usr/bin/env bash
# Usage: board.sh [--owner <label>] [--ready] [--unowned] [--stale <hours>]
# One line per open PR: number, owner label, state label, merge state, failing checks, Review-Record on head, idle hours.
# Last line: counts against the caps, worktree count, free disk. Read-only: one gh call, no writes, no polling.
# Source: ~/sovafit-ops/reviews/chat-setup-fable.md 4.4 (installed copy: ~/sovafit-ops/bin/board.sh).
set -euo pipefail
R=manishajain0824-sys/sovafit; own=""; ready=false; unowned=false; stale=0
usage() { echo "board.sh: $1" >&2; sed -n 2p "$0" | sed 's/^# //' >&2; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --owner) [ -n "${2:-}" ] || usage "--owner needs a label"; own="owner:${2#owner:}"; shift 2 ;;
    --ready) ready=true; shift ;;
    --unowned) unowned=true; shift ;;
    --stale) [ -n "${2:-}" ] || usage "--stale needs a number of hours"; stale=$2; shift 2 ;;
    -h | --help) sed -n 2,4p "$0" | sed 's/^# //'; exit 0 ;;
    *) usage "unknown option $1" ;;
  esac
done
[[ "$stale" =~ ^[0-9]+$ ]] || usage "--stale needs a number of hours"
json=$(gh pr list -R $R --state open --limit 100 \
  --json number,isDraft,labels,mergeStateStatus,headRefOid,updatedAt,statusCheckRollup,comments) \
  || { echo "board.sh: gh pr list failed" >&2; exit 2; }
jq -r --arg own "$own" --argjson ready $ready --argjson unowned $unowned --argjson stale "$stale" '
  .[] | [.labels[].name] as $l | ($l | map(select(startswith("owner:"))) | first // "-") as $o
  | ((now - (.updatedAt | fromdateiso8601)) / 3600 | floor) as $age
  | .headRefOid as $h
  | ([.comments[].body | split("\n")[0] | select(startswith("Review-Record: sha=" + $h + " "))] | last // "") as $rec
  | select(($own == "" or $o == $own) and ($ready | not or ($l | index("ready-to-ship")))
      and ($unowned | not or $o == "-") and $age >= $stale)
  | "#\(.number) \($o) \(if ($l | index("hold")) then "hold" elif ($l | index("ready-to-ship")) then "ready-to-ship"
      elif .isDraft then "draft" else "open" end) \({"CLEAN":"clean","BEHIND":"behind","DIRTY":"conflicts"}[.mergeStateStatus] // (.mergeStateStatus | ascii_downcase))"
    + " fail=\([.statusCheckRollup[]? | select((.name // .context) != "review-record")
      | select((.conclusion // .state) | IN("FAILURE","ERROR","TIMED_OUT","CANCELLED","STARTUP_FAILURE","ACTION_REQUIRED"))] | length)"
    + " record=\(if $rec == "" then "no" elif ($rec | endswith("verdict=approve")) then "yes" else "fix-first" end) \($age)h"' <<<"$json"
wt=$( (git -C "${SOVAFIT_REPO:-$HOME/sovafit}" worktree list 2>/dev/null || true) | wc -l | tr -d ' ')
jq -r --arg wt "$wt" --arg disk "$( (df -h "$HOME" 2>/dev/null || true) | awk 'NR==2{print $4}')" '
  [.[] | [.labels[].name] as $l | {d: .isDraft, h: ($l | index("hold") != null), r: ($l | index("ready-to-ship") != null)}] as $p
  | "caps: open \($p | map(select(.h | not)) | length)/12 (no hold), non-draft \($p | map(select((.d or .h) | not)) | length)/10,"
    + " ready-to-ship \($p | map(select(.r)) | length)/6, hold \($p | map(select(.h)) | length); worktrees \($wt); disk free \($disk)"' <<<"$json"
