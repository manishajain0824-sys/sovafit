#!/usr/bin/env bash
# Tests for reuse-pr-pass.sh (shadow mode) and its wiring in the workflows. Run from anywhere:
#   bash scripts/ci/test-reuse-pr-pass.sh
# Real git repos in a temp dir, made-up API answers (no real names). The point: any doubt must say "full round", and the
# step must never change what runs.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
script="$here/reuse-pr-pass.sh"
fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1: $2"; fail=1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
NOW=1767000000
iso() { jq -rn --argjson t "$1" '$t | todate'; }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com

# The fake API: maps a path to a file in $FIX. A file that starts with ERR is an HTTP failure.
cat > "$tmp/api-stub.sh" <<'STUB'
#!/usr/bin/env bash
p="$1"
case "$p" in
  repos/*/commits/*/pulls*) f=pulls.json ;;
  repos/*/issues/*/timeline*) f=timeline.json ;;
  repos/*/pulls\?state=all*) f=same.json ;;
  repos/*/actions/runs/*/jobs*) id="${p#*/runs/}"; f="jobs-${id%%/*}.json" ;;
  repos/*/actions/runs\?*) f=runs.json ;;
  *) exit 1 ;;
esac
[ -f "$FIX/$f" ] || exit 1
if [ "$(head -c 3 "$FIX/$f")" = ERR ]; then echo "HTTP 500" >&2; exit 1; fi
cat "$FIX/$f"
STUB

# --- git: kind = squash | merge | behind | treediff ---------------------------------------------------------------
mkrepo() { # mkrepo <dir> <kind>: sets P (old main tip), H (PR head), M (new main commit)
  local d="$1" kind="$2" w="$1/w"
  git init -q --bare "$d/origin.git"
  git init -q -b main "$w"
  ( cd "$w" || exit 1
    echo a > a.txt; git add a.txt; git commit -q -m base; P="$(git rev-parse HEAD)"
    git checkout -q -b feature/x; echo f > f.txt; git add f.txt; git commit -q -m feature; H="$(git rev-parse HEAD)"
    git checkout -q main
    case "$kind" in
      squash) git checkout -q "$H" -- f.txt; git commit -q -m "squash"; ;;
      merge) git merge -q --no-ff "$H" -m "merge"; ;;
      behind) echo g > g.txt; git add g.txt; git commit -q -m other; P="$(git rev-parse HEAD)"; git checkout -q "$H" -- f.txt; git commit -q -m squash ;;
      treediff) git checkout -q "$H" -- f.txt; echo extra > extra.txt; git add extra.txt; git commit -q -m squash ;;
    esac
    M="$(git rev-parse HEAD)"
    git push -q "$d/origin.git" main "$H:refs/pull/7/head"
    printf '%s %s %s\n' "$P" "$H" "$M" > "$d/shas" )
  git clone -q "$d/origin.git" "$d/c"
  read -r P H M < "$d/shas"
}

# --- fixtures ---------------------------------------------------------------------------------------------------
# job state per part: full | nomarker | failed | notrun (db also: skippedsteps = green with nothing run, renamed = its
# "Nothing to test" step has another name, cancelled = stopped before any step finished)
jobs_json() { # jobs_json <db> <web> <admin> <visual>: every job finished an hour ago
  jq -n --argjson t "$((NOW - 3600))" --arg db "$1" --arg web "$2" --arg adm "$3" --arg vis "$4" '
    def st($n; $c): {name: $n, conclusion: $c};
    def dbjob: if $db == "notrun" then empty else
      {name: "db", conclusion: (if $db == "failed" then "failure" elif $db == "cancelled" then "cancelled" else "success" end), steps:
        ([st((if $db == "renamed" then "No tests needed" else "Nothing to test" end);
             (if $db == "skippedsteps" then "success" elif $db == "cancelled" then "cancelled" else "skipped" end)), st("Run actions/checkout"; "success")]
         + [st("Evidence: db full"; (if $db == "full" then "success" else "skipped" end))])} end;
    def part($state; $name): if $state == "notrun" then empty else
      {name: $name, conclusion: (if $state == "failed" then "failure" else "success" end), steps: [st("Set up job"; "success")]} end;
    def shards: if $web == "notrun" then empty else (range(1; 9) | {name: ("e2e / e2e (shard \(.)/8)"), conclusion: (if $web == "failed" then "failure" else "success" end), steps: [st("Set up job"; "success")]}) end;
    def mk($s; $n): st($n; (if $s == "full" then "success" else "skipped" end));
    {jobs: ([dbjob, shards, part($adm; "e2e / admin-e2e"), part($vis; "e2e / visual regression"),
      {name: "e2e / e2e", conclusion: "success", steps: [st("Set up job"; "success"), mk($web; "Evidence: web full"), mk($adm; "Evidence: admin full"), mk($vis; "Evidence: visual full")]}]
      | map(. + {status: "completed", completed_at: ($t | todate)}))} | .total_count = (.jobs | length)'
}
run_json() { # run_json <id> <conclusion> <age seconds> [path] [event]
  jq -n --argjson id "$1" --arg c "$2" --argjson u "$((NOW - $3))" --arg path "${4:-.github/workflows/ci.yml}" --arg ev "${5:-pull_request}" --arg h "$H" '
    {id: $id, path: $path, event: $ev, head_sha: $h, head_branch: "feature/x", status: "completed", conclusion: $c,
     repository: {full_name: "acme/app"}, head_repository: {full_name: "acme/app"}, created_at: ($u - 600 | todate), run_started_at: ($u - 600 | todate), updated_at: ($u | todate)}'
}
write_runs() { jq -s '{total_count: length, workflow_runs: .}' > "$FIX/runs.json"; }
base_fix() { # the usual answers for a squash/merge of PR 7
  jq -n --arg m "$M" --arg h "$H" '[{number: 7, merge_commit_sha: $m, merged_at: "2026-12-01T00:00:00Z", base: {ref: "main"}, head: {sha: $h, ref: "feature/x", repo: {full_name: "acme/app"}}}]' > "$FIX/pulls.json"
  echo '[{"event":"labeled"},{"event":"merged"}]' > "$FIX/timeline.json"
  echo '[{"number":7}]' > "$FIX/same.json"
  run_json 101 success 3600 | write_runs
  jobs_json full full full full > "$FIX/jobs-101.json"
}

# --- running -------------------------------------------------------------------------------------------------
out=""
go() { # go [VAR=value ...]: runs the script in the clone with the usual environment
  out="$(cd "$D/c" && env FIX="$FIX" REUSE_API="bash $tmp/api-stub.sh" REUSE_NOW="$NOW" REUSE_MODE_FILE="$tmp/mode" \
    REPO=acme/app EVENT_NAME=push REF=refs/heads/main SHA="$M" BEFORE="$P" RUN_ATTEMPT=1 CUR_WEB=true CUR_ADMIN=true CUR_VISUAL=true CUR_DB=true \
    GH_TOKEN=unused "$@" bash "$script" 2>&1)"; rc=$?
  [ "$rc" = 0 ] || bad "exit code" "script exited $rc (it must always exit 0)"
}
part_is() { # part_is <name> <reused|runs> <test>
  if printf '%s\n' "$out" | grep -Eq "^\| $1 \| runs \| $2 \|"; then ok "$3: $1 $2"; else bad "$3: $1 should be $2" "$(printf '%s' "$out" | tr '\n' '~' | cut -c1-500)"; fi
}
reuses() { local t="$1"; shift; for p in "$@"; do part_is "$p" reused "$t"; done; }
runs_all() { local t="$1"; shift; for p in "$@"; do part_is "$p" runs "$t"; done; }
full_round() { # full_round <test> <reason substring>
  if printf '%s' "$out" | grep -q '^Full round: ' && printf '%s' "$out" | grep -qi -- "$2"; then ok "full round: $1"; else bad "full round: $1" "want [$2], got $(printf '%s' "$out" | tr '\n' '~' | cut -c1-300)"; fi
}
scenario() { D="$tmp/$1"; FIX="$D/fix"; mkdir -p "$FIX"; mkrepo "$D" "$2"; base_fix; echo shadow > "$tmp/mode"; }

# --- reuse cases ---------------------------------------------------------------------------------------------
scenario squash squash; go; reuses "squash merge" web admin visual db
scenario batch merge; go; reuses "batch merge commit" web admin visual db
scenario webui squash; jobs_json notrun full notrun full > "$FIX/jobs-101.json"; go
reuses "web-UI-only PR" web visual; runs_all "web-UI-only PR" admin db
scenario notneeded squash; go CUR_ADMIN=false CUR_DB=false
if printf '%s' "$out" | grep -q '^| admin | not needed'; then ok "parts the classifier does not need stay not needed"; else bad "not needed" "$out"; fi

# --- the PR's runs say no ---------------------------------------------------------------------------------------
scenario narrowed squash; jobs_json full nomarker full full > "$FIX/jobs-101.json"; go
runs_all "narrowed specs" web; reuses "narrowed specs" admin visual db
scenario dbskip squash; jobs_json skippedsteps full full full > "$FIX/jobs-101.json"; go
runs_all "db green with skipped steps (never started)" db; reuses "db skipped" web
scenario dbnomarker squash; jobs_json nomarker full full full > "$FIX/jobs-101.json"; go
runs_all "db started without marker" db
scenario newerred squash
{ run_json 101 success 7200; run_json 102 failure 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; jobs_json full failed full full > "$FIX/jobs-102.json"; go
runs_all "newer red run (whole run red)" web admin visual db
scenario newerredpart squash
{ run_json 101 success 7200; run_json 102 failure 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; jobs_json notrun failed notrun notrun > "$FIX/jobs-102.json"; go
runs_all "newer red run (only web started)" web; reuses "newer red run (only web started)" admin visual db
scenario newercancel squash
{ run_json 101 success 7200; run_json 102 cancelled 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; jobs_json notrun failed notrun notrun > "$FIX/jobs-102.json"; go
runs_all "newer cancelled run" web admin visual db
scenario newercancelempty squash
{ run_json 101 success 7200; run_json 102 cancelled 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; echo '{"total_count":0,"jobs":[]}' > "$FIX/jobs-102.json"; go
runs_all "newer run cancelled before any job" web admin visual db
scenario newergoing squash
{ run_json 101 success 7200; run_json 102 success 3600 | jq '.status = "queued" | .conclusion = null'; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; echo '{"total_count":0,"jobs":[]}' > "$FIX/jobs-102.json"; go
runs_all "newer run still waiting" web admin visual db
scenario newerskipped squash
{ run_json 101 success 7200; run_json 102 skipped 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; echo '{"total_count":0,"jobs":[]}' > "$FIX/jobs-102.json"; go
reuses "newer run that had nothing to do" web admin visual db
scenario rerun squash # run 101 was made first but run again last, and that rerun is red
{ run_json 101 failure 1800 | jq --argjson t "$((NOW - 9000))" '.created_at = ($t | todate) | .run_attempt = 2'; run_json 102 success 3600; } | write_runs
jobs_json full failed full full > "$FIX/jobs-101.json"; jobs_json full full full full > "$FIX/jobs-102.json"; go
runs_all "older run, rerun later and red" web admin visual db
scenario dbolder squash
{ run_json 101 success 7200; run_json 102 success 3600; } | write_runs
jobs_json full full full full > "$FIX/jobs-101.json"; jobs_json skippedsteps full full full > "$FIX/jobs-102.json"; go
reuses "db ran in the older run, had nothing to do in the newer" db
for st in renamed cancelled; do
  scenario "db$st" squash
  { run_json 101 success 7200; run_json 102 success 3600; } | write_runs
  jobs_json full full full full > "$FIX/jobs-101.json"; jobs_json "$st" full full full > "$FIX/jobs-102.json"; go
  runs_all "newer db job $st" db
done
scenario newergreen squash
{ run_json 101 failure 7200; run_json 102 success 3600; } | write_runs
jobs_json full failed full full > "$FIX/jobs-101.json"; jobs_json full full full full > "$FIX/jobs-102.json"; go
reuses "older red, newer green" web admin visual db
job_time() { # job_time <job name> <age seconds | null>: gives one job of run 101 another finish time
  jq --arg n "$1" --argjson t "$([ "$2" = null ] && echo null || echo $((NOW - $2)))" \
    '(.jobs[] | select(.name == $n)).completed_at = (if $t == null then null else ($t | todate) end)' "$FIX/jobs-101.json" > "$FIX/t" && mv "$FIX/t" "$FIX/jobs-101.json"
}
# Age counts per part, from its oldest job: a rerun of only the failed jobs keeps the other jobs' old results but gives
# the run a new updated_at.
scenario old squash
for j in db "e2e / e2e"; do job_time "$j" $((25 * 3600)); done; go
runs_all "25 h old, run touched since" web admin visual db
scenario oldshard squash; job_time "e2e / e2e (shard 3/8)" $((25 * 3600)); go
runs_all "one shard 25 h old" web; reuses "one shard 25 h old" admin visual db
scenario oldadmin squash; job_time "e2e / admin-e2e" $((25 * 3600)); go
runs_all "admin job 25 h old" admin; reuses "admin job 25 h old" web visual db
scenario oldvisual squash; job_time "e2e / visual regression" $((25 * 3600)); go
runs_all "visual job 25 h old" visual; reuses "visual job 25 h old" web admin db
scenario olddb squash; job_time db $((25 * 3600)); go
runs_all "db job 25 h old" db; reuses "db job 25 h old" web admin visual
scenario almostold squash; job_time db $((23 * 3600)); go; reuses "db job 23 h old" db
scenario notime squash; job_time "e2e / e2e (shard 8/8)" null; go
runs_all "a shard without a finish time" web; reuses "a shard without a finish time" admin visual db
scenario future squash; job_time db -600; go; runs_all "finish time in the future" db
scenario wrongpath squash; run_json 101 success 3600 .github/workflows/other.yml | write_runs; go
runs_all "wrong workflow path" web admin visual db
scenario dispatch squash; run_json 101 success 3600 .github/workflows/ci.yml workflow_dispatch | write_runs; go
runs_all "workflow_dispatch run" web admin visual db
scenario readyflow squash; run_json 101 success 3600 .github/workflows/e2e-ready.yml | write_runs; go
reuses "e2e-ready.yml run counts" web admin visual db
scenario norun squash; echo '{"total_count":0,"workflow_runs":[]}' > "$FIX/runs.json"; go
runs_all "no run at all" web admin visual db
scenario otherbranch squash; run_json 101 success 3600 | jq '.head_branch = "feature/y"' | write_runs; go
runs_all "run of another branch" web admin visual db
scenario forkrun squash; run_json 101 success 3600 | jq '.head_repository.full_name = "evil/app"' | write_runs; go
runs_all "run from a fork" web admin visual db
scenario inprogress squash; run_json 101 success 3600 | jq '.status = "in_progress" | .conclusion = null' | write_runs; go
runs_all "run still going" web admin visual db

# --- full round: git and PR facts ------------------------------------------------------------------------------
scenario treediff treediff; go; full_round "tree differs" "files differ"
scenario behind behind; go; full_round "behind main" "behind main"
scenario fork squash; jq '.[0].head.repo.full_name = "evil/app"' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "fork" "fork"
scenario nullrepo squash; jq '.[0].head.repo = null' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "deleted fork repo" "fork"
scenario basechg squash; echo '[{"event":"base_ref_changed"}]' > "$FIX/timeline.json"; go; full_round "base changed" "base"
scenario autobase squash; echo '[{"event":"automatic_base_change_succeeded"}]' > "$FIX/timeline.json"; go; full_round "automatic base change" "base"
scenario reusedbranch squash; echo '[{"number":7},{"number":3}]' > "$FIX/same.json"; go; full_round "branch name reused" "branch name"
scenario twoprs squash; jq '. + [.[0] | .number = 8]' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "two PRs for one commit" "exactly one"
scenario nopr squash; echo '[]' > "$FIX/pulls.json"; go; full_round "no PR (direct push)" "exactly one"
scenario notmerged squash; jq '.[0].merged_at = null' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "PR not merged" "exactly one"
scenario otherbase squash; jq '.[0].base.ref = "dev"' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "base is not main" "main"
scenario wronghead squash; jq --arg x "$(printf 'a%.0s' $(seq 40))" '.[0].head.sha = $x' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "PR head not fetchable" "fetch"
scenario wrongsecond merge; jq --arg x "$(printf 'b%.0s' $(seq 40))" '.[0].head.sha = $x' "$FIX/pulls.json" > "$FIX/p" && mv "$FIX/p" "$FIX/pulls.json"; go; full_round "merge commit with a different head" "second parent"
scenario direct squash; go BEFORE=0000000000000000000000000000000000000000; full_round "no previous tip" "previous tip"
scenario forced squash; go BEFORE="$H"; full_round "before is not the first parent" "first parent"
scenario attempt2 squash; go RUN_ATTEMPT=2; full_round "second attempt" "second attempt"
scenario dispatchev squash; go EVENT_NAME=workflow_dispatch; full_round "not a push" "not a push"
scenario prev squash; go EVENT_NAME=pull_request; full_round "pull_request event" "not a push"
scenario notmain squash; go REF=refs/heads/feature/x; full_round "not main" "not main"
scenario badrepo squash; go 'REPO=a b'; full_round "odd repository name" "repository"

# --- full round: API trouble -----------------------------------------------------------------------------------
for f in pulls timeline same runs jobs-101; do
  scenario "err-$f" squash; echo "ERR" > "$FIX/$f.json"; go; full_round "API 500 on $f" "API error"
  scenario "empty-$f" squash; : > "$FIX/$f.json"; go; full_round "empty answer on $f" "odd or empty"
  scenario "trunc-$f" squash; head -c 10 "$FIX/$f.json" > "$FIX/t" && mv "$FIX/t" "$FIX/$f.json"; go; full_round "truncated JSON on $f" "odd or empty"
done
scenario manyruns squash; jq '.total_count = 150' "$FIX/runs.json" > "$FIX/t" && mv "$FIX/t" "$FIX/runs.json"; go; full_round "more than one page of runs" "one page"
scenario manyjobs squash; jq '.total_count = 150' "$FIX/jobs-101.json" > "$FIX/t" && mv "$FIX/t" "$FIX/jobs-101.json"; go; full_round "more than one page of jobs" "one page"
scenario slow squash; go REUSE_TIMEOUT=0; full_round "timeout" "longer than"
scenario html squash; echo '<html>' > "$FIX/runs.json"; go; full_round "answer is not JSON" "odd or empty"

# --- mode file -------------------------------------------------------------------------------------------------
scenario modeoff squash; echo off > "$tmp/mode"; go; if printf '%s' "$out" | grep -q 'Mode off'; then ok "mode off does nothing"; else bad "mode off" "$out"; fi
scenario modeunk squash; echo maybe > "$tmp/mode"; go; if printf '%s' "$out" | grep -q 'Mode off'; then ok "unknown mode = off"; else bad "unknown mode" "$out"; fi
scenario modeempty squash; : > "$tmp/mode"; go; if printf '%s' "$out" | grep -q 'Mode off'; then ok "empty mode = off"; else bad "empty mode" "$out"; fi
scenario modenone squash; rm -f "$tmp/mode"; go; if printf '%s' "$out" | grep -q 'Mode off'; then ok "missing mode file = off"; else bad "missing mode file" "$out"; fi
scenario modeon squash; echo on > "$tmp/mode"; go; if printf '%s' "$out" | grep -q 'not supported'; then ok "mode on is unsupported here"; else bad "mode on" "$out"; fi
# "off" is the way back, so it must pass here too; "on" isn't built.
case "$(cat "$here/reuse-mode")" in shadow|off) ok "the committed mode file says shadow or off" ;; *) bad "mode file" "reuse-mode must be exactly shadow or off in this step" ;; esac

# --- shadow changes nothing that runs ----------------------------------------------------------------------------
scenario summaryonly squash; : > "$tmp/gh-out"; go GITHUB_OUTPUT="$tmp/gh-out"
if [ ! -s "$tmp/gh-out" ]; then ok "the script never writes job outputs"; else bad "job outputs" "GITHUB_OUTPUT was written"; fi
if grep -qE 'GITHUB_OUTPUT|GITHUB_ENV|GITHUB_PATH' "$script"; then bad "script" "must not mention GITHUB_OUTPUT/ENV/PATH"; else ok "script never touches GITHUB_OUTPUT, ENV or PATH"; fi

# --- workflow wiring -------------------------------------------------------------------------------------------
wf="$root/.github/workflows"
step="$(awk '/- name: Which parts could be reused/{p=1} p' "$wf/changes.yml")"
if printf '%s\n' "$step" | grep -q "if: github.event_name == 'push' && github.ref == 'refs/heads/main'"; then ok "the reuse step runs only on push to main"; else bad "step guard" "missing push-to-main condition"; fi
if [ "$(grep -l 'bash scripts/ci/reuse-pr-pass.sh' "$wf"/*.yml | xargs -n1 basename | tr '\n' ' ')" != "changes.yml " ] || [ "$(grep -c 'bash scripts/ci/reuse-pr-pass.sh' "$wf/changes.yml")" != 1 ]; then bad "script callers" "only changes.yml may call reuse-pr-pass.sh once"; else ok "only changes.yml calls the script, once (PR-only workflows never do)"; fi
if grep -q 'reuse-pr-pass' "$wf/e2e-ready.yml"; then bad "e2e-ready" "must not call the script"; else ok "e2e-ready.yml (PR events only) never calls the script"; fi
printf '%s\n' "$step" | grep -q 'continue-on-error: true' && ok "the reuse step cannot fail the job" || bad "continue-on-error" "missing"
printf '%s\n' "$step" | grep -q 'timeout-minutes:' && ok "the reuse step has a timeout" || bad "timeout" "missing"
# No expression inside the run script (data goes through env:).
runblock="$(printf '%s\n' "$step" | awk '/^        run: \|/{p=1;next} p')"
if printf '%s' "$runblock" | grep -q '\${{'; then bad "injection" "a \${{ }} expression sits inside the run script"; else ok "event data reaches the script only through env:"; fi
# Outputs of the changes job are written only by classify and select (the reuse step must not add or change any).
if grep -n 'GITHUB_OUTPUT' <<<"$step" | grep -q .; then bad "outputs" "the reuse step writes GITHUB_OUTPUT"; else ok "the reuse step writes no job output"; fi
# Only the two read permissions were added.
perm="$(sed -n '/^  changes:/,/^    outputs:/p' "$wf/changes.yml" | grep -E '^      [a-z-]+: ' | sed 's/^ *//' | sort | tr '\n' ' ')"
[ "$perm" = "actions: read contents: read pull-requests: read " ] && ok "changes job: contents, actions, pull-requests read only" || bad "permissions" "[$perm]"
if grep -nE '^\s+[a-z-]+: write' "$wf/changes.yml" | grep -q .; then bad "permissions" "write permission in changes.yml"; else ok "no write permission in changes.yml"; fi
for f in ci.yml e2e-ready.yml; do
  p="$(awk '/^  changes:/{p=1} p&&/uses: .\/.github\/workflows\/changes.yml/{exit} p' "$wf/$f" | grep -E '^      [a-z-]+: ' | sed 's/^ *//' | sort | tr '\n' ' ')"
  [ "$p" = "actions: read contents: read pull-requests: read " ] && ok "$f grants the two read permissions to the changes call" || bad "$f permissions" "[$p]"
done
# Marker names: same text in the script and in the workflows.
for pair in "M_DB:ci.yml" "M_WEB:e2e.yml" "M_ADMIN:e2e.yml" "M_VISUAL:e2e.yml"; do
  var="${pair%%:*}"; file="${pair##*:}"
  name="$(sed -n "s/^$var=\"\\(.*\\)\"\$/\\1/p" "$script")"
  if [ -n "$name" ] && grep -qF "name: \"$name\"" "$wf/$file"; then ok "marker \"$name\" is a step in $file"; else bad "marker $var" "[$name] not found as a step name in $file"; fi
done
# The marker steps are the last steps of their jobs.
last_name() { awk -v job="$2" '$0 ~ "^  "job":"{p=1;next} p&&/^  [a-z-]+:/{p=0} p&&/^      - /&&!/Stop the CI Supabase stack/{l=$0} END{print l}' "$wf/$1"; }
case "$(last_name ci.yml db)" in *"Evidence: db full"*) ok "db marker is the last step of db" ;; *) bad "db marker" "not last: $(last_name ci.yml db)" ;; esac
case "$(last_name e2e.yml e2e)" in *"Evidence: visual full"*) ok "the e2e markers are the last steps of the aggregate job" ;; *) bad "e2e markers" "not last" ;; esac
# Jobs the script looks for exist under those names.
grep -qE '^  admin-e2e:' "$wf/e2e.yml" && grep -qE '^    name: visual regression' "$wf/e2e.yml" && grep -qE '^  e2e-shard:' "$wf/e2e.yml" && grep -qE '^  e2e:' "$wf/e2e.yml" && grep -qE '^  db:' "$wf/ci.yml" && ok "job names the script reads exist" || bad "job names" "e2e.yml/ci.yml no longer have the jobs the script reads"
grep -q 'bash scripts/ci/test-reuse-pr-pass.sh' "$wf/ci.yml" && ok "this test runs in check" || bad "wiring" "ci.yml does not run this test"

[ "$fail" = 0 ] && echo "all ok" || { echo "FAILED"; exit 1; }
