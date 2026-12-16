# Pure metrics computation. Inputs (--argjson): prs, runs, jobs (object runId -> jobs[]), deploys, since, until (YYYY-MM-DD).
def ts: if . == null or . == "" then null else (try fromdateiso8601 catch null) end;
def med: sort | length as $n | if $n == 0 then null elif $n % 2 == 1 then .[($n-1)/2] else (.[$n/2-1] + .[$n/2]) / 2 end;
def p90: sort | length as $n | if $n == 0 then null else .[((0.9 * $n) | ceil) - 1] end;
def r1: if . == null then null else (. * 10 | round) / 10 end;
def r2: if . == null then null else (. * 100 | round) / 100 end;
def hrs: if . == null then null else (. / 3600) | r2 end;
def mins: if . == null then null else (. / 60) | r1 end;
def inwin($f): ($f | ts) as $t | $t != null and $t >= ($since + "T00:00:00Z" | ts) and $t < ($until + "T00:00:00Z" | ts) + 86400;
def isupdate: test("^Merge (remote-tracking )?branch .*(main|master)"; "i") or test("^Merge branch '(main|master)'"; "i");

$prsf[0] as $prs | $runsf[0] as $runs | $deploysf[0] as $deploys | $jobsf[0] as $jobs
| ($prs | map(select(.mergedAt != null and (inwin(.mergedAt))))) as $mp
| ($mp | map(((.mergedAt | ts) - (.createdAt | ts)))) as $ttm
| ($mp | map(
    ([.reviews[]? | .submittedAt // .createdAt | ts | select(. != null)] | min) as $fr
    | select($fr != null) | ((.mergedAt | ts) - $fr) | select(. >= 0))) as $rtm
| ($runs | map(select(.status == "completed" and (.conclusion // "") != "cancelled" and (.conclusion // "") != "skipped" and inwin(.createdAt)))) as $cr
| ($cr | map(((.updatedAt | ts) - ((.startedAt // .createdAt) | ts)) | select(. >= 0))) as $dur
| ($mp | map(.headRefName)) as $branches
| ($runs | map(select(.event == "pull_request" and ((.headBranch) as $b | $branches | index($b) != null)))) as $prruns
| ($cr | map(select($jobs[(.databaseId | tostring)] != null))) as $withjobs
| ($withjobs | map(
    $jobs[(.databaseId | tostring)] as $js
    | def skipped($pat): [$js[] | select(.name | test($pat; "i"))] as $m
        | ($m | length) == 0 or ($m | all(.conclusion == "skipped" or ((.startedAt | ts) != null and (.completedAt | ts) != null and ((.completedAt | ts) - (.startedAt | ts)) < 20)));
      {db: skipped("(^|[^a-z])db($|[^a-z])|database|pgtap"), e2e: skipped("e2e")})) as $sk
| ($mp | map([.commits[]? | .messageHeadline // "" | select(isupdate)] | length)) as $upd
| (($deploys // []) | map(select(.conclusion == "success" and inwin(.createdAt)))) as $dp
| (((($until + "T00:00:00Z") | ts) - (($since + "T00:00:00Z") | ts)) / 86400 + 1) as $days
| {
    window: {since: $since, until: $until, days: $days},
    merged_prs: ($mp | length),
    pr_turnaround_created_to_merged_hours: {median: ($ttm | med | hrs), p90: ($ttm | p90 | hrs)},
    pr_turnaround_first_review_to_merged_hours: {median: ($rtm | med | hrs), p90: ($rtm | p90 | hrs), n: ($rtm | length)},
    ci_duration_minutes: {median: ($dur | med | mins), p90: ($dur | p90 | mins), n: ($dur | length)},
    ci_runs_per_merged_pr: (if ($mp | length) == 0 then null else (($prruns | length) / ($mp | length)) | r2 end),
    ci_pr_runs_counted: ($prruns | length),
    skipped_fraction: {
      db: (if ($sk | length) == 0 then null else ([$sk[] | select(.db)] | length) / ($sk | length) | r2 end),
      e2e: (if ($sk | length) == 0 then null else ([$sk[] | select(.e2e)] | length) / ($sk | length) | r2 end),
      runs_with_job_data: ($sk | length)},
    branch_update_merges: {total: ($upd | add // 0), per_pr: (if ($mp | length) == 0 then null else (($upd | add // 0) / ($mp | length)) | r2 end)},
    staging_deploys: {total: ($dp | length), per_day: (if $deploys == null then null else (($dp | length) / $days) | r2 end)}
  }
