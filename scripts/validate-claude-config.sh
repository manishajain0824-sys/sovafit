#!/usr/bin/env bash
# Validates Claude Code configuration (.claude/) and keeps its safeguards.
# CI skips the app tests for .claude/**-only changes, so this is what guards them.
# Usage: bash scripts/validate-claude-config.sh [root-dir]
set -u
ROOT="${1:-.}"
S="$ROOT/.claude/settings.json"
fail=0
bad() { echo "FAIL: $*"; fail=1; }

[ -f "$S" ] || { echo "FAIL: $S missing"; exit 1; }
jq -e . "$S" >/dev/null 2>&1 || { echo "FAIL: $S is not valid JSON"; exit 1; }

# Required deny rules (exact strings).
for r in 'Bash(git push --force *)' 'Bash(git push -f *)' 'Bash(git push origin main *)' \
  'Bash(gh pr merge * --admin*)' 'Bash(gh api *rulesets*)' 'Bash(gh api *actions/secrets*)' \
  'Bash(gh api *branches/*/protection*)' 'Bash(git push origin HEAD:main *)' 'Bash(gh pr merge --admin*)' \
  'Bash(gh api *pulls/*/merge*)' 'Bash(gh api *environments*)' 'Bash(gh api *actions/permissions*)' 'Bash(gh secret set*)' 'Bash(gh secret delete*)' \
  'Bash(gh variable set*)' 'Bash(gh variable delete*)' 'Bash(gh repo edit*)'; do
  jq -e --arg r "$r" '(.permissions.deny // []) | index($r)' "$S" >/dev/null || bad "deny rule missing: $r"
done

# Deploy must ask.
jq -e '(.permissions.ask // []) | map(select(test("deploy-production"))) | length > 0' "$S" >/dev/null \
  || bad "ask rule for deploy-production missing"

# Nothing risky is auto-allowed.
risky=$(jq -r '(.permissions.allow // [])[] | select(test("deploy|gh pr merge|gh api|secret|variable|rulesets|--admin|git push"))' "$S")
[ -z "$risky" ] || bad "risky allow entries: $risky"

# No blanket allows, no bypass mode.
broad=$(jq -r '(.permissions.allow // [])[] | select(. == "Bash" or . == "Bash(*)" or . == "*" or test("^Bash\\((gh|git|pnpm|bash|sh|curl) \\*\\)$"))' "$S")
[ -z "$broad" ] || bad "blanket allow entries: $broad"
dm=$(jq -r '.permissions.defaultMode // empty' "$S")
case "$dm" in bypassPermissions|dontAsk) bad "defaultMode '$dm' not allowed" ;; esac

# Compact window numeric and sane.
w=$(jq -r '.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW // empty' "$S")
if [ -n "$w" ]; then
  case "$w" in *[!0-9]*) bad "compact window not numeric: $w" ;; *) [ "$w" -le 250000 ] || bad "compact window $w > 250000" ;; esac
fi

# Agents: allowed models only (never fable); reviewer cannot edit.
for f in "$ROOT"/.claude/agents/*.md; do
  [ -f "$f" ] || continue
  m=$(awk '/^---$/{c++} c==1&&/^model:/{sub(/^model:[ \t]*/,"");print;exit}' "$f")
  case "$m" in haiku|sonnet|opus|inherit|"") ;; *) bad "$f: model '$m' not allowed (fable needs owner approval)" ;; esac
  if [ "$(basename "$f")" = reviewer.md ]; then
    t=$(awk '/^---$/{c++} c==1&&/^tools:/{print;exit}' "$f")
    [ -n "$t" ] || bad "reviewer.md has no tools: line (must be an explicit read-only list)"
    case "$t" in *Edit*|*Write*|*MultiEdit*|*NotebookEdit*) bad "reviewer.md has write tools: $t" ;; esac
    h=$(grep -oE '[A-Za-z0-9_./$"{}-]*reviewer-readonly-bash\.sh' "$f" | head -1)
    [ -n "$h" ] && [ -x "$ROOT/.claude/hooks/reviewer-readonly-bash.sh" ] || bad "reviewer read-only Bash hook missing or not executable"
  fi
done

# Hooks referenced in settings exist and are executable.
while IFS= read -r cmd; do
  p=$(printf '%s' "$cmd" | sed -E 's/^"?\$CLAUDE_PROJECT_DIR"?//; s/"$//')
  [ -x "$ROOT$p" ] || bad "hook missing or not executable: $p"
done < <(jq -r '.hooks // {} | .[][]?.hooks[]?.command' "$S")

# No secret-looking strings in Claude config or workflows.
dirs=(); for d in .claude .github; do [ -d "$ROOT/$d" ] && dirs+=("$ROOT/$d"); done
hits=$(grep -rEn --exclude-dir=worktrees --exclude-dir=node_modules --exclude=settings.local.json 'sk-ant-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}' \
  "${dirs[@]}" 2>/dev/null | sed -E 's/(.{40}).*/\1.../')
[ -z "$hits" ] || bad "secret-like string found: $hits"

[ "$fail" = 0 ] && echo "Claude config OK"
exit "$fail"
