#!/usr/bin/env bash
# Usage: ci-queue.sh   One line: queue light, active CI runs, open non-draft PRs. Read-only.
# If gh fails (offline, auth, rate limit) it prints UNKNOWN (treat as AMBER) and still exits 0.
# Source: ~/sovafit-ops/reviews/ci-bottleneck-fable.md 4.4 (installed copy: ~/sovafit-ops/bin/ci-queue.sh).
R=manishajain0824-sys/sovafit
num() { case "$1" in '' | *[!0-9]*) return 1 ;; esac; }
q=$(gh run list -R $R --workflow ci.yml --status queued --json databaseId --jq length 2>/dev/null)
p=$(gh run list -R $R --workflow ci.yml --status in_progress --json databaseId --jq length 2>/dev/null)
o=$(gh pr list -R $R --state open --limit 100 --json isDraft,labels \
  --jq '[.[]|select(.isDraft|not)|select(([.labels[].name]|index("hold"))|not)]|length' 2>/dev/null)
if ! num "$q" || ! num "$p"; then
  echo "UNKNOWN (treat as AMBER): gh could not read the CI queue; only fixes to ready-to-ship PRs push"; exit 0
fi
num "$o" || o="?"
a=$((q + p)); s=GREEN; [ "$a" -ge 3 ] && s=AMBER; [ "$a" -ge 6 ] && s=RED
echo "$s: $a CI runs active ($q queued, $p running); $o open non-draft PRs (cap 10)"
