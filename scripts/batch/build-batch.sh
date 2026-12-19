#!/usr/bin/env bash
# Usage: build-batch.sh [--push] [--open-pr] [--max N] <pr> [<pr>...]
# ATTENDED batch integration (docs/proposals/merge-automation.md (a)). Builds batch/<yyyymmdd>-<n> from the tip of
# origin/main in a temp worktree by `git merge --no-ff` of each member's EXACT head sha, in planner order. Default is a
# DRY RUN: local only, nothing is pushed or opened, and the local branch is removed again. A conflicting member is
# dropped (never resolved). Risky PRs (rule-2 list of review-record-eval.sh), PRs the planner says are not ready,
# and members beyond 8 are dropped. Holds the `main-merge` lock (scripts/sessions/lock.sh) for the whole run.
#   --push      push the branch (no force) after re-checking every member head and the main tip
#   --open-pr   (needs --push) open the integration PR with a "Batch-Members: #a@<sha> ..." body line
# It NEVER merges, approves, posts Review-Records, labels or calls gh api. Exit 0 ok, 1 nothing to batch/aborted, 2 usage, 3 lock held.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); S=$(cd "$HERE/.." && pwd)
R=${BATCH_REPO:-manishajain0824-sys/sovafit}; REMOTE=${BATCH_REMOTE:-origin}; MAXM=8
PUSH=0; OPEN=0; prs=()
while [ $# -gt 0 ]; do case "$1" in
  --push) PUSH=1;; --open-pr) OPEN=1;;
  --max) shift; MAXM=${1:-x}; [[ $MAXM =~ ^[1-8]$ ]] || { echo "build-batch: --max must be 1-8" >&2; exit 2; };;
  -h|--help) sed -n 2,11p "$0" | sed 's/^# \{0,1\}//'; exit 0;;
  [0-9]*) [[ $1 =~ ^[0-9]+$ ]] || { echo "build-batch: PR must be a number: $1" >&2; exit 2; }; prs+=("$1");;
  *) echo "build-batch: unknown argument: $1" >&2; exit 2;; esac; shift; done
[ ${#prs[@]} -gt 0 ] || { echo "Usage: build-batch.sh [--push] [--open-pr] [--max N] <pr>..." >&2; exit 2; }
[ "$OPEN" = 0 ] || [ "$PUSH" = 1 ] || { echo "build-batch: --open-pr needs --push" >&2; exit 2; }

# Risky regex: single source of truth is review-record-eval.sh (rule 2).
RISKY_RE=$(sed -n "s/^RISKY_RE='\(.*\)'\$/\1/p" "$S/review-record-eval.sh")
[ -n "$RISKY_RE" ] || { echo "build-batch: cannot read RISKY_RE from review-record-eval.sh" >&2; exit 2; }
RISKY_RE="$RISKY_RE|^\""   # git still quotes paths with " \\ or control chars: any quoted path counts as risky
rc=0; printf 'x\n' | grep -iE "$RISKY_RE" >/dev/null 2>&1 || rc=$?   # a regex grep cannot read never means "safe"
[ "$rc" -le 1 ] || { echo "build-batch: RISKY_RE is not a valid regex" >&2; exit 2; }

if ! out=$(bash "$S/sessions/lock.sh" acquire main-merge "build-batch $$"); then echo "build-batch: $out" >&2; exit 3; fi
WT=""; BR=""; KEEP=0
cleanup() {
  [ -z "$WT" ] || git worktree remove --force "$WT" >/dev/null 2>&1 || true
  [ -z "$BR" ] || [ "$KEEP" = 1 ] || git branch -D "$BR" >/dev/null 2>&1 || true
  bash "$S/sessions/lock.sh" release main-merge >/dev/null 2>&1 || true
}
trap cleanup EXIT

git fetch -q "$REMOTE" main
M=$(git rev-parse "refs/remotes/$REMOTE/main")
plan=$(bash "$HERE/batch-plan.sh" --order "${prs[@]}") || { echo "build-batch: planner failed" >&2; exit 1; }
members=(); dropped=()
for pr in "${prs[@]}"; do grep -q "^$pr " <<<"$plan" || dropped+=("#$pr: not ready or risky per planner"); done
n=0; used=()
while read -r pr sha; do
  [ -n "${pr:-}" ] || continue
  if [ "$n" -ge "$MAXM" ]; then dropped+=("#$pr: over the max of $MAXM"); continue; fi
  if ! git fetch -q "$REMOTE" "refs/pull/$pr/head" 2>/dev/null || [ "$(git rev-parse FETCH_HEAD)" != "$sha" ]; then
    dropped+=("#$pr: head is not $sha (moved or unfetchable)"); continue; fi
  mb=$(git merge-base "$M" "$sha") || { dropped+=("#$pr: no merge base"); continue; }
  rk=$(git -c core.quotePath=false diff --no-renames --name-only "$mb" "$sha" | { rc=0; grep -iE "$RISKY_RE" || rc=$?; [ "$rc" -le 1 ] || echo "(risky-path regex error)"; } | head -1)
  if [ -n "$rk" ]; then dropped+=("#$pr: risky path $rk (ships alone)"); continue; fi
  members+=("$pr@$sha"); n=$((n+1))
done <<<"$plan"

day=$(date +%Y%m%d); i=1
while git show-ref --verify --quiet "refs/heads/batch/$day-$i" || git ls-remote --exit-code --heads "$REMOTE" "batch/$day-$i" >/dev/null 2>&1; do i=$((i+1)); done
BR="batch/$day-$i"; WT=$(mktemp -d "${TMPDIR:-/tmp}/build-batch.XXXXXX")
git worktree add -q -b "$BR" "$WT" "$M"
G=(git -C "$WT" -c user.name="batch-integration" -c user.email="batch-integration@users.noreply.github.com" -c commit.gpgsign=false -c core.hooksPath=/dev/null)
merged=()
for m in ${members[@]+"${members[@]}"}; do
  pr=${m%@*}; sha=${m#*@}
  if "${G[@]}" merge -q --no-ff -m "Merge #$pr@$sha into $BR" "$sha" >/dev/null 2>&1; then merged+=("#$m")
  else "${G[@]}" merge --abort >/dev/null 2>&1 || "${G[@]}" reset -q --hard HEAD; dropped+=("#$pr: merge conflict (dropped, not resolved; goes alone)"); fi
done
echo "Base: origin/main @ $M"
[ ${#dropped[@]} -eq 0 ] || printf 'Dropped: %s\n' "${dropped[@]}"
if [ ${#merged[@]} -eq 0 ]; then echo "build-batch: nothing to batch" >&2; exit 1; fi
LINE="Batch-Members: ${merged[*]}"; TIP=$(git -C "$WT" rev-parse HEAD)
echo "Branch: $BR @ $TIP"; echo "$LINE"
if [ "$PUSH" = 0 ]; then echo "DRY RUN: nothing pushed, local branch removed. Add --push (and --open-pr) to go on."; exit 0; fi

# Before pushing: every member head must still be the PR's current head, and main must not have moved.
for m in "${merged[@]}"; do
  pr=${m#\#}; pr=${pr%@*}; sha=${m#*@}
  cur=$(gh pr view "$pr" -R "$R" --json headRefOid --jq .headRefOid) || { echo "build-batch: cannot re-read #$pr" >&2; exit 1; }
  [ "$cur" = "$sha" ] || { echo "build-batch: ABORT, #$pr head moved ($sha -> $cur). Nothing pushed." >&2; exit 1; }
done
git fetch -q "$REMOTE" main
[ "$(git rev-parse "refs/remotes/$REMOTE/main")" = "$M" ] || { echo "build-batch: ABORT, main moved since the build. Nothing pushed; re-run." >&2; exit 1; }
git push -q "$REMOTE" "$BR:refs/heads/$BR"; KEEP=1; echo "Pushed $BR"
if [ "$OPEN" = 1 ]; then
  body=$(printf 'Integration PR: %s PR(s) merged in planner order, no edits.\n\n%s\n\nCI runs once on this head. Merge with a MERGE COMMIT (not squash) so member PRs close by themselves.\n' "${#merged[@]}" "$LINE")
  gh pr create -R "$R" --base main --head "$BR" --title "chore: batch $day-$i (${#merged[@]} PRs)" --body "$body"
fi
