#!/usr/bin/env bash
# Frees disk on the dev Mac (docs/runbooks/mac-hygiene.md). Run at session start and after merges.
#   scripts/mac-hygiene.sh            # remove finished worktrees, prune, clear old DerivedData, print free space
#   scripts/mac-hygiene.sh --dry-run  # only list what would be removed
# A worktree is removed only when its branch's PR is MERGED or CLOSED and it has no uncommitted or untracked
# changes. The main checkout, the worktree you run this from and worktrees without a PR are never touched.
set -euo pipefail

dry=false
[ "${1:-}" != --dry-run ] || dry=true
here=$(git rev-parse --show-toplevel)
main=$(git worktree list --porcelain | awk '/^worktree /{print substr($0, 10); exit}')

git worktree list --porcelain | awk '/^worktree /{p=substr($0, 10)} /^branch /{print p "\t" substr($0, 19)}' |
  while IFS=$'\t' read -r path branch; do
    [ "$path" != "$main" ] && [ "$path" != "$here" ] || continue
    state=$(gh pr list --head "$branch" --state all --json state --jq '.[0].state // "none"' 2>/dev/null || echo error)
    case "$state" in MERGED | CLOSED) ;; *) continue ;; esac
    if [ ! -d "$path" ]; then
      echo "gone     $path ($branch, PR $state): pruned below"
    elif [ -n "$(git -C "$path" status --porcelain 2>/dev/null || echo dirty)" ]; then
      echo "keep     $path ($branch, PR $state): has uncommitted changes"
    elif $dry; then
      echo "would rm $path ($branch, PR $state)"
    else
      git -C "$main" worktree unlock "$path" 2>/dev/null || true
      git -C "$main" worktree remove --force "$path" && echo "removed  $path ($branch, PR $state)"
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
