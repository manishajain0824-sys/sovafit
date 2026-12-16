#!/usr/bin/env bash
# Read-only delivery metrics for a date window. Uses only `gh` (list/api GETs) and jq.
# Usage: report.sh [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--repo OWNER/NAME] [--json] [--no-jobs] [--jobs-sample N]
# Job lookups are sampled (every k-th completed run, default N=150) because each costs one API call.
# Default window: last 14 days. --no-jobs skips the per-run job lookups (db/e2e skip fraction becomes n/a).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
since=""; until_=""; repo=""; json=0; nojobs=0; sample=150
while [ $# -gt 0 ]; do
  case "$1" in
    --since) since=$2; shift 2;; --until) until_=$2; shift 2;; --repo) repo=$2; shift 2;;
    --json) json=1; shift;; --no-jobs) nojobs=1; shift;; --jobs-sample) sample=$2; shift 2;;
    *) echo "unknown arg: $1" >&2; exit 2;;
  esac
done
today=$(jq -nr 'now | strftime("%Y-%m-%d")')
[ -n "$until_" ] || until_=$today
[ -n "$since" ] || since=$(jq -nr --arg u "$until_" '(($u + "T00:00:00Z") | fromdateiso8601) - 13*86400 | strftime("%Y-%m-%d")')
re='^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
[[ $since =~ $re && $until_ =~ $re ]] || { echo "dates must be YYYY-MM-DD" >&2; exit 2; }
[ -n "$repo" ] || repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
R=(--repo "$repo")
# runs are fetched 14 days before the window so PRs merged early in it still count their earlier runs
pad=$(jq -nr --arg s "$since" '(($s + "T00:00:00Z") | fromdateiso8601) - 14*86400 | strftime("%Y-%m-%d")')

# reviews+commits make GraphQL queries heavy, so list merged PRs one day at a time (limit 40, warn if hit)
prs='[]'; d=$since
while [[ ! $d > $until_ ]]; do
  chunk=$(gh pr list "${R[@]}" --state merged --search "merged:$d" --limit 40 \
    --json number,createdAt,mergedAt,headRefName,reviews,commits 2>/dev/null || echo '[]')
  echo "$chunk" | jq -e 'type=="array"' >/dev/null 2>&1 || { echo "warning: PR listing failed for $d" >&2; chunk='[]'; }
  [ "$(jq length <<<"$chunk")" -lt 40 ] || echo "warning: PR listing hit the 40 cap for $d" >&2
  prs=$(jq -c -s 'add | unique_by(.number)' <(echo "$prs") <(echo "$chunk"))
  d=$(jq -nr --arg s "$d" '(($s + "T00:00:00Z") | fromdateiso8601) + 86400 | strftime("%Y-%m-%d")')
done
# gh caps one listing at 1000 results, so list CI runs in 2-day chunks and merge them
runs='[]'; cs=$pad
while [[ ! $cs > $until_ ]]; do
  ce=$(jq -nr --arg s "$cs" '(($s + "T00:00:00Z") | fromdateiso8601) + 86400 | strftime("%Y-%m-%d")')
  [[ ! $ce > $until_ ]] || ce=$until_
  chunk=$(gh run list "${R[@]}" --workflow CI --created "$cs..$ce" --limit 1000 \
    --json databaseId,headBranch,event,status,conclusion,createdAt,startedAt,updatedAt 2>/dev/null || echo '[]')
  echo "$chunk" | jq -e 'type=="array"' >/dev/null 2>&1 || chunk='[]'
  [ "$(jq length <<<"$chunk")" -lt 1000 ] || echo "warning: CI run listing hit the 1000 cap for $cs..$ce" >&2
  runs=$(jq -c -s 'add | unique_by(.databaseId)' <(echo "$runs") <(echo "$chunk"))
  cs=$(jq -nr --arg s "$ce" '(($s + "T00:00:00Z") | fromdateiso8601) + 86400 | strftime("%Y-%m-%d")')
done
deploys=$(gh run list "${R[@]}" --workflow "Deploy staging" --created "$since..$until_" --limit 5000 \
  --json conclusion,createdAt 2>/dev/null || echo 'null')
[ -n "$deploys" ] || deploys=null
for v in prs runs deploys; do echo "${!v}" | jq -e . >/dev/null 2>&1 || eval "$v=null"; done
[ "$prs" != null ] || prs='[]'; [ "$runs" != null ] || runs='[]'

jobs='{}'
if [ "$nojobs" = 0 ]; then
  ids=$(jq -r --arg s "$since" --arg u "$until_" '.[] | select(.status=="completed" and (.createdAt[0:10] >= $s) and (.createdAt[0:10] <= $u)) | .databaseId' <<<"$runs" | jq -Rn --argjson n "$sample" '[inputs] | length as $l | if $l <= $n then .[] else (. as $a | range(0; $n) | $a[(. * $l / $n | floor)]) end')
  jd=$(mktemp -d)
  export repo jd
  # 8 lookups in parallel; a failed lookup just leaves that run out of the skip fraction
  echo "$ids" | xargs -P 8 -I{} bash -c 'gh api "repos/$repo/actions/runs/{}/jobs?per_page=100" --jq "[.jobs[] | {name, conclusion, startedAt: .started_at, completedAt: .completed_at}]" > "$jd/{}.json" 2>/dev/null || rm -f "$jd/{}.json"'
  files=$(find "$jd" -name '*.json' | head -1)
  if [ -n "$files" ]; then
    jobs=$(for f in "$jd"/*.json; do jq -c --arg id "$(basename "$f" .json)" 'select(type=="array") | {($id): .}' "$f" 2>/dev/null; done | jq -sc 'add // {}')
  fi
fi

# inputs go through files: the JSON can exceed the OS argument-size limit
wd=$(mktemp -d); trap 'rm -rf "$wd" "${jd:-}"' EXIT
printf '%s' "$prs" > "$wd/prs"; printf '%s' "$runs" > "$wd/runs"; printf '%s' "$deploys" > "$wd/deploys"; printf '%s' "$jobs" > "$wd/jobs"
out=$(jq -n --slurpfile prsf "$wd/prs" --slurpfile runsf "$wd/runs" --slurpfile deploysf "$wd/deploys" --slurpfile jobsf "$wd/jobs" \
  --arg since "$since" --arg until "$until_" -f "$here/compute.jq")
if [ "$json" = 1 ]; then echo "$out"; exit 0; fi
jq -r '
  def n: if . == null then "n/a" else tostring end;
  "## Delivery metrics \(.window.since) .. \(.window.until) (\(.window.days) days)\n",
  "| Metric | Value |", "|---|---|",
  "| Merged PRs | \(.merged_prs) |",
  "| PR turnaround created->merged, median / p90 (h) | \(.pr_turnaround_created_to_merged_hours.median | n) / \(.pr_turnaround_created_to_merged_hours.p90 | n) |",
  "| PR turnaround first review->merged, median / p90 (h) | \(.pr_turnaround_first_review_to_merged_hours.median | n) / \(.pr_turnaround_first_review_to_merged_hours.p90 | n) (n=\(.pr_turnaround_first_review_to_merged_hours.n)) |",
  "| CI duration, median / p90 (min) | \(.ci_duration_minutes.median | n) / \(.ci_duration_minutes.p90 | n) (n=\(.ci_duration_minutes.n)) |",
  "| CI runs per merged PR | \(.ci_runs_per_merged_pr | n) |",
  "| Runs with db skipped / e2e skipped | \(.skipped_fraction.db | n) / \(.skipped_fraction.e2e | n) (runs with job data: \(.skipped_fraction.runs_with_job_data)) |",
  "| Branch-update merge commits (total / per PR) | \(.branch_update_merges.total) / \(.branch_update_merges.per_pr | n) |",
  "| Staging deploys (total / per day) | \(.staging_deploys.total) / \(.staging_deploys.per_day | n) |"
' <<<"$out"
