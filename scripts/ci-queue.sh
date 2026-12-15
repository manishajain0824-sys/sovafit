#!/usr/bin/env bash
# Usage: ci-queue.sh   One line: queue light, active CI runs, open non-draft PRs. Read-only.
R=manishajain0824-sys/sovafit
q=$(gh run list -R $R --workflow ci.yml --status queued --json databaseId --jq length)
p=$(gh run list -R $R --workflow ci.yml --status in_progress --json databaseId --jq length)
o=$(gh pr list -R $R --state open --limit 100 --json isDraft,labels \
  --jq '[.[]|select(.isDraft|not)|select(([.labels[].name]|index("hold"))|not)]|length')
a=$((q + p)); s=GREEN; [ "$a" -ge 3 ] && s=AMBER; [ "$a" -ge 6 ] && s=RED
echo "$s: $a CI runs active ($q queued, $p running); $o open non-draft PRs (cap 10)"
