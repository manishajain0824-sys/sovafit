#!/usr/bin/env bash
# Usage: pnpm check:stamp   Runs pnpm check on a clean tree and, on a pass, records the tree hash in
# <git-common-dir>/check-ok. .claude/hooks/ci-queue-guard.sh lets `git push` through only for a stamped tree.
# Source: ~/sovafit-ops/reviews/ci-bottleneck-fable.md 4.4. Local only: no network, no commits.
set -euo pipefail
git diff --quiet HEAD || { echo "check:stamp: uncommitted changes; commit first, then stamp the commit you push." >&2; exit 1; }
pnpm check
git rev-parse 'HEAD^{tree}' >> "$(git rev-parse --git-common-dir)/check-ok"
echo "check:stamp: tree $(git rev-parse --short 'HEAD^{tree}') stamped"
