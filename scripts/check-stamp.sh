#!/usr/bin/env bash
# Usage: pnpm check:stamp   Runs pnpm check on a clean tree and, on a pass, records the tree hash in
# <git-common-dir>/check-ok. .claude/hooks/ci-queue-guard.sh lets `git push` through only for a stamped tree.
# Source: ~/sovafit-ops/reviews/ci-bottleneck-fable.md 4.4. Local only: no network, no commits.
set -euo pipefail
# Untracked files fail too (git-ignored ones do not): pnpm check would test them, but the push would not carry them.
if [ -n "$(git status --porcelain --untracked-files=normal)" ]; then
  echo "check:stamp: uncommitted or untracked files; commit or remove them, then stamp the commit you push:" >&2
  git status --short | head -10 >&2; exit 1
fi
pnpm check
git rev-parse 'HEAD^{tree}' >> "$(git rev-parse --git-common-dir)/check-ok"
echo "check:stamp: tree $(git rev-parse --short 'HEAD^{tree}') stamped"
