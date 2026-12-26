#!/usr/bin/env bash
# Decides the `review-record` status for a PR head (docs/runbooks/review-records.md). Called by
# .github/workflows/review-record.yml from a checkout of main, with the PR head and base branch fetched as git
# objects only: nothing from the PR is checked out or run. Everything here reads commits and trees as data.
#   scripts/review-record-eval.sh <head-sha> <pr-base-branch> <records-file> [<members-file>]
# <pr-base-branch>: the PR's base branch name from the API. Anything but `main` fails: every check below (the carry,
#   the risky paths) is made against main ($MAIN_REF, default refs/remotes/origin/main, fetched by the caller), never
#   against a branch the PR author can pick. The workflow re-runs on a base change (a pull_request `edited`
#   event, via review-record-trigger.yml).
# <records-file>: one "<sha> <scope> <verdict> <reviewer> [bot|human]" per line, in comment order, from writers only.
#   A missing 5th field means human. A bot approve never overrides an unresolved human fix-first on the same sha:
#   only a later human approve resolves it (a bot fix-first still counts as fix-first).
# <members-file> (optional, rule 3 only): one "<member-head-sha> <member-pr-base> <member-pr-current-head>" per line, read by
#   the caller from the integration PR's `Batch-Members:` line and the GitHub API (never from the PR's files). The members'
#   own records go in <records-file> too (same format, writers/bot only), so a human fix-first on any of them blocks.
# Prints "<success|pending|failure> <description>". `pending` only when the head has no record of its own (and none
# carried): it still blocks a merge (the merge train needs `success`) but is not shown as a failed check. Exits non-zero only on bad input; the caller treats that as failure.
#
# Rules:
#   1. The newest record for the head says verdict=approve (a bot approve does not count over a human fix-first). If the head has no record, its approval can be CARRIED
#      from its first parent when the head is a pure update from main: a two-parent merge whose second
#      parent is on main, whose tree is exactly what re-merging the two parents gives (no hand edits,
#      no conflicts), and whose risky paths are a subset of the first parent's. This repeats up to MAX_CARRY times
#      (a branch updated twice). Any commit on the way that has a record decides: fix-first stays fix-first.
#   2. If the PR touches a risky path, some approve record with scope=full or scope=security names the head or one
#      of its ancestors that is a PR-only commit (not reachable from main) whose own risky paths (vs main) include
#      every risky path of the head. An older full record cannot cover risky paths added after it, and a commit
#      already on main proves nothing about this PR.
#   3. BATCH CARRY (only when a members file is given and the head has no record of its own): the head is an
#      integration branch of `git merge --no-ff` commits made on main's tip. Walking first parents from the head
#      reaches main's tip only through 2-parent merges (at most MAX_BATCH=8); every second parent is a listed member
#      head that is still its PR's current head, whose PR targets main, and whose exact sha has an approve record (no
#      unresolved human fix-first on ANY sha in the records, member or older batch head); re-merging each parent pair gives exactly that commit's tree (no hand edits, no
#      conflict resolution); and no file of the integrated diff, nor of any member's own diff, is on the risky list.
#      Anything else fails closed. Risky or hand-edited batches need a record on the integration head itself.
set -euo pipefail

{ [ $# -eq 3 ] || [ $# -eq 4 ]; } || { echo "usage: $0 <head-sha> <pr-base-branch> <records-file> [<members-file>]" >&2; exit 2; }
head=$1 pr_base=$2 records=$3 members=${4:-}
MAX_BATCH=8
base=${MAIN_REF:-refs/remotes/origin/main}
MAX_CARRY=${MAX_CARRY:-5}
# Auth (sign-in) paths are risky too: Supabase clients and keys, proxy, the phone's secure storage and links, admin and coach
# security, the coach gate, worker cookies (#660 security review). batch-plan.sh and build-batch.sh read this line.
RISKY_RE='^(supabase/migrations/|\.github/|supabase/functions/|apps/web/src/app/security|scripts/|\.claude/|CLAUDE\.md$|SECURITY\.md$|docs/security-model\.md$)|auth|sign-?(in|out)|two-step|password|recovery|(^|[/_.-])otp([/_.-]|$)|(^|/)proxy\.ts$|/lib/supabase(/|\.ts$)|/lib/(secure-storage|device-secret|reset-link|confirm-link)\.ts$|/worker/cookies\.ts$|/(admin|coach)-security/|/coach-gate/|billing|(^|/)middleware\.ts$|(^|/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$|^"'
EMPTY_TREE=4b825dc642cb6eb9a060e54bf8d69288fbee4904

# No attributes from any tree (a PR cannot steer the re-merge with .gitattributes) and no rename guessing beyond
# git's defaults. Repo config comes from main's checkout, never from the PR.
g() { git -c attr.tree="$EMPTY_TREE" -c core.attributesFile=/dev/null "$@"; }

[[ $head =~ ^[0-9a-f]{40}$ ]] || { echo "bad head sha" >&2; exit 2; }
[ "$pr_base" = main ] || { echo "failure PR base is $pr_base, not main: checked again when it targets main"; exit 0; }
g cat-file -e "$head^{commit}" 2> /dev/null || { echo "failure Could not verify: head ${head:0:7} not fetched"; exit 0; }
g rev-parse --verify --quiet "$base^{commit}" > /dev/null || { echo "failure Could not verify: main not fetched"; exit 0; }
# A regex grep cannot read must never mean "no risky path".
rc=0; printf 'x\n' | grep -iE "$RISKY_RE" > /dev/null 2>&1 || rc=$?
[ "$rc" -le 1 ] || { echo "failure Could not verify: the risky-path regex is invalid"; exit 0; }

# Newest record for a sha, as "<verdict> by <reviewer> (<scope>) on <sha7>", or empty.
# The latest human record anywhere on the PR decides: if it is a fix-first, bot approves count for nothing (a rebase
# or amend gives the flagged commit a new sha, so this is not tied to the head or its ancestors). A human approve clears it.
hf=$(awk '($5 != "bot") { v = $3 } END { print (v == "fix-first") ? 1 : 0 }' "$records")
newest() {
  awk -v s="$1" -v hf="$hf" '$1 == s {
    if ($5 == "bot" && $3 == "approve" && hf == 1) next
    v = $3 " by " $4 " (" $2 ") on " substr(s, 1, 7)
  } END { print v }' "$records"
}

# Risky paths a commit's PR diff touches (three-dot against main, like the PR's file list), sorted. Fails (so every
# caller fails closed) when grep errors (exit 2, e.g. a broken RISKY_RE); exit 1 is just "no risky path".
risky_of() {
  local mb
  mb=$(g merge-base "$base" "$1") || return 1
  g -c core.quotePath=false diff --no-renames --name-only "$mb" "$1" | { rc=0; grep -iE "$RISKY_RE" || rc=$?; [ "$rc" -le 1 ]; } | sort -u
}

# Succeeds (printing nothing) when $1 is a pure update of its first parent from main; otherwise prints why.
clean_update() {
  local c=$1 parents p1 p2 tree want new old
  read -r -a parents <<< "$(g rev-list --no-walk --parents "$c")"
  [ "${#parents[@]}" -eq 3 ] || { echo "not a two-parent merge"; return 1; }
  p1=${parents[1]} p2=${parents[2]}
  g merge-base --is-ancestor "$p2" "$base" 2> /dev/null || { echo "second parent ${p2:0:7} is not on main"; return 1; }
  tree=$(g merge-tree --write-tree --no-messages "$p1" "$p2" 2> /dev/null) || { echo "re-merge conflicts"; return 1; }
  want=$(g rev-parse "$c^{tree}")
  [ "$tree" = "$want" ] || { echo "merge has hand edits"; return 1; }
  new=$(risky_of "$c") && old=$(risky_of "$p1") || { echo "no merge base"; return 1; }
  [ -z "$(comm -23 <(printf '%s\n' "$new") <(printf '%s\n' "$old") | grep . || true)" ] \
    || { echo "update adds a risky path"; return 1; }
}

# Rule 3. Succeeds printing "<n> member(s) ..." when $1 is a clean batch; otherwise prints why and fails.
batch_carry() {
  local c=$1 m parents p1 p2 tree n=0 seen=" " cur want line mbase mcur r
  m=$(g rev-parse --verify --quiet "$base^{commit}") || { echo "main not fetched"; return 1; }
  [ -s "$members" ] || { echo "no members listed"; return 1; }
  # Human fix-first is per sha here: a later human approve on ANOTHER sha (a member, or a newer batch head) clears nothing.
  [ "$hf" = 0 ] || { echo "a human fix-first is the latest human record"; return 1; }
  r=$(awk '($5 != "bot") { v[$1] = $3 } END { for (k in v) if (v[k] == "fix-first") { print substr(k, 1, 7); exit } }' "$records")
  [ -z "$r" ] || { echo "unresolved human fix-first on ${r}"; return 1; }
  cur=$c
  while [ "$cur" != "$m" ]; do
    n=$((n + 1))
    [ "$n" -le "$MAX_BATCH" ] || { echo "more than $MAX_BATCH members"; return 1; }
    read -r -a parents <<< "$(g rev-list --no-walk --parents "$cur")"
    [ "${#parents[@]}" -eq 3 ] || { echo "${cur:0:7} is not a 2-parent merge on the way to main's tip"; return 1; }
    p1=${parents[1]} p2=${parents[2]}
    case "$seen" in *" $p2 "*) echo "member ${p2:0:7} listed twice"; return 1 ;; esac
    seen="$seen$p2 "
    line=$(awk -v s="$p2" '$1 == s { print; exit }' "$members")
    [ -n "$line" ] || { echo "second parent ${p2:0:7} is not a listed member"; return 1; }
    read -r _ mbase mcur _ <<< "$line"
    [ "$mbase" = main ] || { echo "member ${p2:0:7} targets $mbase, not main"; return 1; }
    [ "$mcur" = "$p2" ] || { echo "member head moved (${p2:0:7} is no longer its PR's head)"; return 1; }
    case "$(newest "$p2")" in approve*) ;; *) echo "member ${p2:0:7} has no approve record (or an unresolved fix-first)"; return 1 ;; esac
    tree=$(g merge-tree --write-tree --no-messages "$p1" "$p2" 2> /dev/null) || { echo "merge of ${p2:0:7} conflicts on re-merge"; return 1; }
    want=$(g rev-parse "$cur^{tree}")
    [ "$tree" = "$want" ] || { echo "merge of ${p2:0:7} has hand edits"; return 1; }
    r=$(risky_of "$p2") || { echo "no merge base for member ${p2:0:7}"; return 1; }
    [ -z "$r" ] || { echo "member ${p2:0:7} touches a risky path (${r%%$'\n'*})"; return 1; }
    cur=$p1
  done
  [ "$n" -gt 0 ] || { echo "head is main's tip, no members"; return 1; }
  r=$(risky_of "$c") || { echo "no merge base with main"; return 1; }
  [ -z "$r" ] || { echo "integrated diff touches a risky path (${r%%$'\n'*})"; return 1; }
  echo "$n member(s), each approved on its exact head, merges unedited"
}

cur=$head carried=0 why=""
latest=$(newest "$cur")
while [ -z "$latest" ] && [ "$carried" -lt "$MAX_CARRY" ]; do
  why=$(clean_update "$cur") || break
  cur=$(g rev-parse "$cur^1")
  carried=$((carried + 1))
  latest=$(newest "$cur")
done

if [ -z "$latest" ] && [ "$carried" -eq 0 ] && [ -n "$members" ]; then
  if bwhy=$(batch_carry "$head"); then echo "success Batch carry: $bwhy"; else echo "failure Batch carry refused: $bwhy"; fi
  exit 0
fi

if [ -z "$latest" ]; then
  [ "$carried" -eq 0 ] && [ -n "$why" ] && why=" (no carry: $why)"
  [ "$carried" -gt 0 ] && why=" (carried $carried update(s) to ${cur:0:7}, which has none)"
  [ -s "$records" ] || { echo "pending Waiting for a Review-Record: none yet for ${head:0:7}"; exit 0; }
  # Any fix-first anywhere in the PR's records (an earlier head, a batch member) stays a failure: only a head with no
  # record and no fix-first on file is still just waiting for its review.
  if awk '$3 == "fix-first" { f = 1 } END { exit !f }' "$records"; then
    echo "failure No Review-Record for head ${head:0:7}$why"
  else
    echo "pending Waiting for a Review-Record for head ${head:0:7}$why"
  fi
  exit 0
fi
case "$latest" in
  approve*) ;;
  *) echo "failure Newest record: $latest"; exit 0 ;;
esac

risky=$(risky_of "$head") || { echo "failure Could not verify: no merge base with main"; exit 0; }
risky_all=$risky
risky=${risky%%$'\n'*}
if [ -n "$risky" ]; then
  ok=""
  while read -r sha scope verdict _; do
    [ "$verdict" = approve ] && { [ "$scope" = full ] || [ "$scope" = security ]; } || continue
    [[ $sha =~ ^[0-9a-f]{40}$ ]] || continue
    case "$(newest "$sha")" in approve*) ;; *) continue ;; esac
    g merge-base --is-ancestor "$sha" "$head" 2> /dev/null || continue
    ! g merge-base --is-ancestor "$sha" "$base" 2> /dev/null || continue
    at=$(risky_of "$sha") || continue
    [ -z "$(comm -23 <(printf '%s\n' "$risky_all") <(printf '%s\n' "$at") | grep . || true)" ] || continue
    ok=yes
    break
  done < "$records"
  [ -n "$ok" ] || { echo "failure Risky path ($risky) needs an approved full or security record"; exit 0; }
fi

if [ "$carried" -gt 0 ]; then
  echo "success Carried over $carried clean update(s) from main: $latest"
else
  echo "success Newest record: $latest"
fi
