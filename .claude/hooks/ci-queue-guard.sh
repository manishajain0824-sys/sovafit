#!/usr/bin/env bash
# PreToolUse(Bash): stop pushes and branch updates that waste the shared CI queue. Exit 2 = blocked, with the reason.
# Source: ~/sovafit-ops/reviews/ci-bottleneck-fable.md 4.4. A speed bump, not a security boundary: the ruleset and
# required checks are the real controls. Fails open: any error (no jq, no git, gh down) allows the command.
# Merge session: SOVAFIT_MERGE_SESSION=1 skips it. Test: scripts/ci-queue-guard.unit.test.ts (runs in pnpm check).
cmd=$(jq -r '.tool_input.command // ""' 2>/dev/null) || exit 0; R=manishajain0824-sys/sovafit
[ "${SOVAFIT_MERGE_SESSION:-}" = 1 ] && exit 0
num() { case "$1" in '' | *[!0-9]*) return 1 ;; esac; }
if grep -qE '(gh +pr +update-branch|/update-branch)' <<<"$cmd"; then
  echo "Blocked: only the merge session updates branches from main (CLAUDE.md, CI queue rules)." >&2; exit 2
fi
grep -qE '(^|[;&|] *)git push' <<<"$cmd" || exit 0
tree=$(git rev-parse 'HEAD^{tree}' 2>/dev/null) || exit 0
gcd=$(git rev-parse --git-common-dir 2>/dev/null) || exit 0
grep -qx "$tree" "$gcd/check-ok" 2>/dev/null || {
  echo "Blocked: this commit has no local pass. Run pnpm check:stamp, then push once." >&2; exit 2; }
br=$(git branch --show-current 2>/dev/null); [ -n "$br" ] || exit 0
p=$(gh run list -R $R --workflow ci.yml --branch "$br" --status in_progress --json databaseId --jq length 2>/dev/null)
if num "$p" && [ "$p" -gt 0 ]; then
  echo "Blocked: CI is still running on $br; a push now cancels it. Wait, or let it fail first." >&2; exit 2
fi
a=$(gh run list -R $R --workflow ci.yml --status queued --json databaseId --jq length 2>/dev/null)
if num "$a" && [ "$a" -ge 6 ]; then
  v=$(gh pr view "$br" -R $R --json labels,isDraft --jq 'if .isDraft then "ok" else .labels[].name end' 2>/dev/null) || exit 0
  grep -qxE 'ok|ready-to-ship' <<<"$v" || {
    echo "Blocked: CI queue is RED ($a queued). Only drafts and ready-to-ship fixes push now." >&2; exit 2; }
fi
exit 0
