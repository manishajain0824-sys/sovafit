#!/usr/bin/env bash
# Merges pull requests one at a time, each tested on top of the one before (docs/runbooks/review-records.md).
#   scripts/merge-train.sh 101 102 103
# For each PR, in order: if it is behind main, update the branch (a merge of main). Then wait for every check on the
# head, require the `review-record` status to be green, squash-merge exactly that head, then wait for CI on main's
# merge commit to pass before starting the next. After an update, review-record stays green only if the approval
# carried forward (a clean update with no hand edits); otherwise the train STOPS so the new head can get a scoped
# re-review, and prints the command to resume. Stops at the first failure; PRs after it are left untouched.
set -euo pipefail

[ $# -gt 0 ] || { echo "usage: $0 <pr-number>..." >&2; exit 2; }
REPO=${REPO:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}
POLL=${POLL:-20}

say() { printf '[merge-train %s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { say "STOP: $*"; exit 1; }
head_of() { gh api "repos/$REPO/pulls/$1" --jq .head.sha; }

wait_checks() {
  local pr=$1 head=$2 n=0
  # Give GitHub time to register the runs for a new head before watching them.
  until gh api "repos/$REPO/commits/$head/check-runs" --jq '.total_count' | grep -qv '^0$'; do
    n=$((n + 1)); [ "$n" -le 30 ] || die "#$pr: no checks started on ${head:0:7}"
    sleep "$POLL"
  done
  sleep "$POLL"
  # review-record is judged separately below and may stay pending until a record is posted, so it is left out of the
  # wait (`gh pr checks --watch` cannot filter and would wait on it). Polls every other check until none is pending.
  # gh exits 1 when a check failed and 8 while some are pending; both still print the JSON, anything else is an error.
  local buckets rc
  while :; do
    rc=0
    buckets=$(gh pr checks "$pr" --repo "$REPO" --json name,bucket \
      --jq '[.[] | select(.name != "review-record") | .bucket] | unique | join(" ")') || rc=$?
    case "$rc" in 0 | 1 | 8) ;; *) die "#$pr: could not read the checks on ${head:0:7}" ;; esac
    # Empty output (API error, no checks reported) must never read as green.
    [ -n "$buckets" ] || die "#$pr: no checks read on ${head:0:7}"
    case " $buckets " in
      *" fail "* | *" cancel "*) die "#$pr: a check failed on ${head:0:7} (gh pr checks $pr)" ;;
      *" pending "*) sleep "$POLL" ;;
      *) break ;;
    esac
  done
}

# The review-record status on a head, waiting (up to ~10 minutes) for the workflow to post it.
record_of() {
  local head=$1 state n=0
  while :; do
    state=$(gh api "repos/$REPO/commits/$head/status" \
      --jq '[.statuses[] | select(.context == "review-record")][0].state // "missing"')
    [ "$state" = missing ] && [ "$n" -lt 30 ] || { echo "$state"; return; }
    n=$((n + 1)); sleep "$POLL"
  done
}

wait_main_ci() {
  local sha=$1 run="" n=0
  until [ -n "$run" ]; do
    n=$((n + 1)); [ "$n" -le 30 ] || die "no CI run on main for ${sha:0:7}"
    sleep "$POLL"
    run=$(gh run list --repo "$REPO" --workflow ci.yml --branch main --commit "$sha" \
      --json databaseId --jq '.[0].databaseId // empty')
  done
  say "main CI run $run for ${sha:0:7}: waiting"
  gh run watch "$run" --repo "$REPO" --exit-status --interval "$POLL" > /dev/null \
    || die "CI on main failed for ${sha:0:7} (gh run view $run). Fix main before merging more."
}

i=0
for pr in "$@"; do
  i=$((i + 1))
  [ "$(gh pr view "$pr" --repo "$REPO" --json state --jq .state)" = OPEN ] || die "#$pr is not open"
  head=$(head_of "$pr")
  base=$(gh api "repos/$REPO/pulls/$pr" --jq .base.ref)
  [ "$base" = main ] || die "#$pr targets $base, not main (review-record only passes PRs into main)"
  behind=$(gh api "repos/$REPO/compare/$base...$head" --jq .behind_by)
  if [ "$behind" != 0 ]; then
    say "#$pr is $behind commit(s) behind $base: updating"
    gh pr update-branch "$pr" --repo "$REPO" > /dev/null || die "#$pr: update failed (conflict?). Rebase it by hand."
    n=0
    while [ "$(head_of "$pr")" = "$head" ]; do
      n=$((n + 1)); [ "$n" -le 30 ] || die "#$pr: head did not move after update"
      sleep 2
    done
    head=$(head_of "$pr")
    say "#$pr updated to ${head:0:7}: checking that the approval carried forward"
    record=$(record_of "$head")
    [ "$record" = success ] || die "#$pr updated to $head and the approval did not carry ($record: a hand edit, \
a conflict or a new risky path). Get a scoped review record for that sha, then run: $0 ${*:$i}"
  fi

  say "#$pr head ${head:0:7}: waiting for checks"
  wait_checks "$pr" "$head"
  record=$(gh api "repos/$REPO/commits/$head/status" \
    --jq '[.statuses[] | select(.context == "review-record")][0].state // "missing"')
  [ "$record" = success ] || die "#$pr: review-record is $record on ${head:0:7}"
  changed=$(gh api "repos/$REPO/compare/$base...$head" --jq '.files | length')
  [ "$changed" != 0 ] || die "#$pr: no changes against $base; the squash commit would be empty"

  gh pr merge "$pr" --repo "$REPO" --squash --match-head-commit "$head" > /dev/null || die "#$pr: merge refused"
  merged=$(gh pr view "$pr" --repo "$REPO" --json mergeCommit --jq '.mergeCommit.oid // empty')
  [ -n "$merged" ] || die "#$pr: no merge commit (queued or auto-merge?). Check the PR by hand."
  [ "$(gh api "repos/$REPO/commits/$merged" --jq '.files | length')" != 0 ] || die "#$pr: merge commit ${merged:0:7} is empty"
  say "#$pr merged as ${merged:0:7}"
  wait_main_ci "$merged"
  say "#$pr: main is green"
done
say "done: $*"
