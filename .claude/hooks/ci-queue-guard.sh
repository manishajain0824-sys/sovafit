#!/usr/bin/env bash
# PreToolUse(Bash): stop pushes and branch updates that waste the shared CI queue. Exit 2 = blocked, with the reason.
# Source: ~/sovafit-ops/reviews/ci-bottleneck-fable.md 4.4. A speed bump, not a security boundary: the ruleset and
# required checks are the real controls. Fails open: any error (no jq, no git, gh down) allows the command.
# Merge session: SOVAFIT_MERGE_SESSION=1 in the environment when Claude Code is launched skips it (an inline
# `SOVAFIT_MERGE_SESSION=1 git push` does not: the hook runs before the command). See docs/runbooks/merge-coordinator.md.
# Test: scripts/ci-queue-guard.unit.test.ts (runs in pnpm check).
cmd=$(jq -r '.tool_input.command // ""' 2>/dev/null) || exit 0; R=manishajain0824-sys/sovafit
[ "${SOVAFIT_MERGE_SESSION:-}" = 1 ] && exit 0
num() { case "$1" in '' | *[!0-9]*) return 1 ;; esac; }
# Only a gh command in command position counts, so text inside quotes (echo "gh pr update-branch") passes.
if grep -qE '(^|[;&|(][[:space:]]*)gh[[:space:]]+(pr[[:space:]]+update-branch|api[[:space:]][^;&|]*update-branch)' <<<"$cmd"; then
  echo "Blocked: only the merge session updates branches from main (CLAUDE.md, CI queue rules)." >&2; exit 2
fi
grep -qE '(^|[;&|][[:space:]]*)git([[:space:]]+-C[[:space:]]+[^[:space:];&|]+)?[[:space:]]+push([[:space:]]|$)' <<<"$cmd" || exit 0
# Check the repo the push runs in, not the session cwd: a leading `cd <dir> &&` (or `;`) and/or `git -C <dir> push`.
# No eval: only a literal path (optionally quoted, leading ~) is used. A path with $ or a backtick, or one that does not
# exist (e.g. `git -C "$WT" push`), cannot be resolved, so the hook fails open and allows the push.
cdto() {
  local d=$1; d=${d#[\"\']}; d=${d%[\"\']}
  case "$d" in '' | *'$'* | *'`'*) exit 0 ;; esac
  case "$d" in '~' | '~/'*) d="$HOME${d:1}" ;; esac
  cd "$d" 2>/dev/null || exit 0
}
cdre='^[[:space:]]*cd[[:space:]]+([^[:space:];&|]+)[[:space:]]*(&&|;)'
rest=$cmd
[[ $cmd =~ $cdre ]] && { cdto "${BASH_REMATCH[1]}"; rest=${cmd#"${BASH_REMATCH[0]}"}; }
# Any other cd (not leading, or with a computed path) moves the push somewhere we cannot know: fail open.
grep -qE '(^|[;&|(][[:space:]]*)(cd|pushd)([[:space:]]|$)' <<<"$rest" && exit 0
cre='git[[:space:]]+-C[[:space:]]+([^[:space:];&|]+)[[:space:]]+push'
[[ $cmd =~ $cre ]] && cdto "${BASH_REMATCH[1]}"
# Another repo (origin is not this one, or none): not ours to guard, allow.
url=$(git remote get-url origin 2>/dev/null) || exit 0
url=$(tr '[:upper:]' '[:lower:]' <<<"${url%/}"); url=${url%.git}
case "$url" in *[/:]"$R") ;; *) exit 0 ;; esac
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
