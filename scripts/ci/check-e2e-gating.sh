#!/usr/bin/env bash
# Guards two-tier CI (F7, docs/runbooks/ci.md). The required check `e2e / e2e` must stay PENDING on a head where the e2e
# suite has not run: GitHub counts a skipped check as passing. That holds only while:
#   - the e2e callers (ci.yml and e2e-ready.yml job `e2e`) are skipped, never run, when e2e should not run: a skipped
#     reusable-workflow caller creates a check named `e2e`, not `e2e / e2e`. No status function (always(), cancelled(),
#     failure(), success()) in their `if:`, and they need `changes` (and in ci.yml `check`), so a failed or skipped need
#     skips them. If one ran with `changes` skipped, its inputs would be empty (full=false) and `e2e / e2e` would go green
#     with "Nothing to test".
#   - the inner job `e2e` of e2e.yml (the check `e2e / e2e` itself) is never skipped by its own `if:` (only
#     `!cancelled()`; a cancelled run reports cancelled) and fails unless every part it needs passed.
#   - e2e-ready.yml runs only with the `ready-to-ship` label on a non-draft, non-batch PR, and an added label other than
#     `ready-to-ship` (owner:*, native ...) does not start it.
# Usage: bash scripts/ci/check-e2e-gating.sh [workflows dir]   (default .github/workflows). Exit 1 on any breach.
# Tested by scripts/ci/test-e2e-gating.sh.
set -u
dir="${1:-.github/workflows}"
bad=0
no() { echo "e2e gating: $*" >&2; bad=1; }

# block FILE JOB: the lines of job JOB (from "  JOB:" to the next job key or top-level key).
block() { awk -v j="  $2:" '$0 == j {on=1; print; next} on && (/^  [A-Za-z0-9_-]+:/ || /^[A-Za-z]/) {exit} on {print}' "$1"; }
# jobif FILE JOB: the job's `if:` value on one line (folded `>-` continuation lines joined).
jobif() { block "$1" "$2" | awk '/^    if:/ {on=1; sub(/^    if:[ ]*(>-)?[ ]*/, ""); s=$0; next}
  on && /^      / {sub(/^ +/, ""); s=s " " $0; next} on {exit} END {print s}'; }
has() { case "$1" in *"$2"*) return 0;; esac; return 1; }
nostatus() { local w="$1" v="$2"; for f in 'always()' 'cancelled()' 'failure()' 'success()'; do
  has "$v" "$f" && no "$w: if: uses $f (a caller must be skipped, not run, when e2e should not run)"; done; }

ci="$dir/ci.yml"; ready="$dir/e2e-ready.yml"; e2e="$dir/e2e.yml"
for f in "$ci" "$ready" "$e2e"; do [ -f "$f" ] || { no "missing $f"; }; done
[ "$bad" = 0 ] || exit 1

# Inner job: the check `e2e / e2e`.
inner="$(block "$e2e" e2e)"
[ -n "$inner" ] || no "e2e.yml has no job e2e"
[ "$(jobif "$e2e" e2e)" = '${{ !cancelled() }}' ] || no "e2e.yml job e2e: if: must be exactly \${{ !cancelled() }} (any other condition can report skipped = passing)"
for n in e2e-shard admin-e2e visual; do
  has "$inner" "needs.$n.result != 'success'" || no "e2e.yml job e2e: no step failing when $n did not pass"; done

# ci.yml caller: main, manual run and same-repo batch PRs only, after check and the fingerprint guard.
cb="$(block "$ci" e2e)"; ci_if="$(jobif "$ci" e2e)"
nostatus "ci.yml job e2e" "$ci_if"
[ "$ci_if" = "github.event_name != 'pull_request' || (github.event.pull_request.head.repo.full_name == github.repository && startsWith(github.head_ref, 'batch/'))" ] \
  || no "ci.yml job e2e: if: changed; on a PR it may run only for a same-repo batch/* head (two-tier CI)"
has "$cb" "needs: [changes, check, mobile-fingerprint]" || no "ci.yml job e2e: must need changes, check and mobile-fingerprint"
has "$cb" "uses: ./.github/workflows/e2e.yml" || no "ci.yml job e2e: must call e2e.yml"

# e2e-ready.yml: triggers, the label gate on `changes`, and the caller.
grep -qx '    types: \[labeled, synchronize, reopened, ready_for_review\]' "$ready" \
  || no "e2e-ready.yml: pull_request types must be exactly [labeled, synchronize, reopened, ready_for_review]"
rc_if="$(jobif "$ready" changes)"
nostatus "e2e-ready.yml job changes" "$rc_if"
for c in "github.event.pull_request.draft != true" \
         "(github.event.action != 'labeled' || github.event.label.name == 'ready-to-ship')" \
         "contains(github.event.pull_request.labels.*.name, 'ready-to-ship')" \
         "!(github.event.pull_request.head.repo.full_name == github.repository && startsWith(github.head_ref, 'batch/'))"; do
  has "$rc_if" "$c" || no "e2e-ready.yml job changes: if: lost the clause $c"; done
# Exactly one `||` (inside the label clause), so no clause can be or-ed away.
[ "$(printf '%s' "$rc_if" | grep -o '||' | wc -l | tr -d ' ')" = 1 ] || no "e2e-ready.yml job changes: if: must join its clauses with && only"
rb="$(block "$ready" e2e)"
nostatus "e2e-ready.yml job e2e" "$(jobif "$ready" e2e)"
has "$rb" "needs: [changes]" || no "e2e-ready.yml job e2e: must need changes"
has "$rb" "uses: ./.github/workflows/e2e.yml" || no "e2e-ready.yml job e2e: must call e2e.yml"

exit $bad
