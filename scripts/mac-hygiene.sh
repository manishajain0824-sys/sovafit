#!/usr/bin/env bash
# Frees disk on the dev Mac (docs/runbooks/mac-hygiene.md). Run at session start and after merges.
#   scripts/mac-hygiene.sh            # remove finished worktrees, prune, clear old DerivedData, print free space
#   scripts/mac-hygiene.sh --dry-run  # only list what would be removed
# A worktree is removed only when its branch's PR is MERGED or CLOSED, it is not locked, it has no uncommitted or
# untracked changes, and every git-ignored env file in it (.env*) is an identical copy of the main checkout's file
# (the .worktreeinclude copy of supabase/functions/.env). Anything else is kept and the reason printed. The main
# checkout, the worktree you run this from and worktrees without a PR are never touched.
set -euo pipefail

dry=false
[ "${1:-}" != --dry-run ] || dry=true
here=$(git rev-parse --show-toplevel)
main=$(git worktree list --porcelain | awk '/^worktree /{print substr($0, 10); exit}')

# Ignored env files in a worktree (also inside ignored folders) that are not an identical copy of the main
# checkout's file at the same path.
own_env_files() {
  local entry f
  git -C "$1" status --porcelain=v1 -z --ignored --untracked-files=all |
    while IFS= read -r -d '' entry; do
      f=${entry#!! }
      [ "$f" != "$entry" ] || continue
      case "${f##*/}" in .env*) cmp -s "$1/$f" "$main/$f" || echo "$f" ;; esac
    done
}

# One line per worktree: path, branch, locked (1/0).
git worktree list --porcelain |
  awk '/^worktree /{p=substr($0, 10); b=""; l=0} /^branch /{b=substr($0, 19)} /^locked/{l=1}
       /^$/{if (b != "") print p "\t" b "\t" l; b=""} END{if (b != "") print p "\t" b "\t" l}' |
  while IFS=$'\t' read -r path branch locked; do
    [ "$path" != "$main" ] && [ "$path" != "$here" ] || continue
    state=$(gh pr list --head "$branch" --state all --json state --jq '.[0].state // "none"' 2>/dev/null || echo error)
    case "$state" in MERGED | CLOSED) ;; *) continue ;; esac
    what="$path ($branch, PR $state)"
    if [ ! -d "$path" ]; then
      echo "gone     $what: pruned below"
    elif [ "$locked" = 1 ]; then
      echo "keep     $what: locked (an agent may still use it; unlock it yourself if not)"
    elif [ -n "$(git -C "$path" status --porcelain 2>/dev/null || echo dirty)" ]; then
      echo "keep     $what: has uncommitted or untracked changes"
    elif ! env=$(own_env_files "$path"); then
      echo "keep     $what: could not check its env files"
    elif [ -n "$env" ]; then
      echo "keep     $what: has its own env files: $(echo "$env" | tr '\n' ' ')"
    elif $dry; then
      echo "would rm $what"
    else
      git -C "$main" worktree remove --force "$path" && echo "removed  $what"
    fi
  done

$dry || git -C "$main" worktree prune

derived="$HOME/Library/Developer/Xcode/DerivedData"
if [ -d "$derived" ]; then
  if $dry; then
    find "$derived" -mindepth 1 -maxdepth 1 -mtime +2 -print | sed 's/^/would rm /'
  else
    find "$derived" -mindepth 1 -maxdepth 1 -mtime +2 -exec rm -rf {} +
  fi
fi

df -h / | awk 'NR == 2 {print "free disk: " $4}'
