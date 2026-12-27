#!/usr/bin/env bash
# PreToolUse hook for the reviewer subagent (.claude/agents/reviewer.md): lets its Bash tool run only read-only git and
# gh commands, one at a time. Anything else is blocked (exit 2) with a message telling the reviewer what is allowed.
cmd=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const c=JSON.parse(s).tool_input?.command??"";if(!c.includes("\0"))process.stdout.write(c)}catch{}})' 2>/dev/null)

block() {
  echo "Reviewer is read-only: $1. Allowed: git status|log|diff|show|fetch|merge-base|rev-parse|ls-files|ls-tree|blame|grep, gh pr view|list|diff|checks, gh run view|list. One command per call, no pipes, redirects or substitutions." >&2
  exit 2
}

[ "${#cmd}" -le 8000 ] || block "the command is too long"
# No chaining, pipes, redirects, substitutions or newlines.
case "$cmd" in
  *';'* | *'&'* | *'|'* | *'>'* | *'<'* | *'$('* | *'`'* | *$'\n'*) block "shell operators are not allowed" ;;
esac
# git options that write files.
case "$cmd" in
  *--output* | *' -o '* | *--ext-diff*) block "options that write files or run programs are not allowed" ;;
esac

# The same, and options that run a program, however they are quoted, shortened or joined.
reason=$(printf '%s' "$cmd" | node "$(dirname "$0")/reviewer-readonly-args.mjs" 2>/dev/null) || block "${reason:-the command could not be checked}"

read -r prog sub rest <<<"$cmd"
case "$prog $sub" in
  "git status" | "git log" | "git diff" | "git show" | "git fetch" | "git merge-base" | "git rev-parse" | \
    "git ls-files" | "git ls-tree" | "git blame" | "git grep") exit 0 ;;
  "gh pr")
    read -r _ _ action _ <<<"$cmd"
    case "$action" in view | list | diff | checks) exit 0 ;; esac
    ;;
  "gh run")
    read -r _ _ action _ <<<"$cmd"
    case "$action" in view | list) exit 0 ;; esac
    ;;
esac
block "'$prog $sub' is not on the list"
