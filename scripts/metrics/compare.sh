#!/usr/bin/env bash
# Before/after table. Usage: compare.sh BEFORE_SINCE BEFORE_UNTIL AFTER_SINCE AFTER_UNTIL [--repo R] [--no-jobs]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 4 ] || { echo "usage: compare.sh BEFORE_SINCE BEFORE_UNTIL AFTER_SINCE AFTER_UNTIL [--repo R] [--no-jobs]" >&2; exit 2; }
bs=$1; bu=$2; as=$3; au=$4; shift 4
b=$("$here/report.sh" --since "$bs" --until "$bu" --json "$@")
a=$("$here/report.sh" --since "$as" --until "$au" --json "$@")
jq -nr --argjson b "$b" --argjson a "$a" '
  def n: if . == null then "n/a" else tostring end;
  def d($x; $y): if $x == null or $y == null then "n/a" else (($y - $x) * 100 | round / 100) as $v | (if $v > 0 then "+" else "" end) + ($v | tostring) end;
  def row($label; f): ($b | f) as $x | ($a | f) as $y | "| \($label) | \($x | n) | \($y | n) | \(d($x; $y)) |";
  "## Before \($b.window.since)..\($b.window.until) vs after \($a.window.since)..\($a.window.until)\n",
  "| Metric | Before | After | Delta |", "|---|---|---|---|",
  row("Merged PRs"; .merged_prs),
  row("PR turnaround created->merged median (h)"; .pr_turnaround_created_to_merged_hours.median),
  row("PR turnaround created->merged p90 (h)"; .pr_turnaround_created_to_merged_hours.p90),
  row("PR turnaround first review->merged median (h)"; .pr_turnaround_first_review_to_merged_hours.median),
  row("CI duration median (min)"; .ci_duration_minutes.median),
  row("CI duration p90 (min)"; .ci_duration_minutes.p90),
  row("CI runs per merged PR"; .ci_runs_per_merged_pr),
  row("db skipped fraction"; .skipped_fraction.db),
  row("e2e skipped fraction"; .skipped_fraction.e2e),
  row("Branch-update merges per PR"; .branch_update_merges.per_pr),
  row("Staging deploys per day"; .staging_deploys.per_day)'
