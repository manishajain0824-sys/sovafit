#!/usr/bin/env bash
# Shadow mode (step A1): works out which parts of a push-to-main CI round (web, admin, visual, db) could be reused from
# the merged PR's own passing round, and WRITES THE ANSWER TO STDOUT (the changes job appends it to the run summary).
# It changes nothing that runs: no job output depends on it. Any doubt, error, odd JSON or timeout = "full round"; the
# script always exits 0 so it can never fail the changes job. Policy and the proof: docs/runbooks/ci.md.
#
# Input (environment, never command-line text):
#   REPO=owner/name  EVENT_NAME  REF  SHA  BEFORE  RUN_ATTEMPT   (from github.*)
#   CUR_WEB CUR_ADMIN CUR_VISUAL CUR_DB   (what classify-changes.sh decided: true|false)
#   GH_TOKEN (read-only: actions, pull-requests)
# Test hooks (never set in a workflow): REUSE_API (command that takes an API path), REUSE_NOW (epoch seconds),
#   REUSE_MODE_FILE, REUSE_TIMEOUT, REUSE_REPLAY_NO_MARKERS (replay over old runs).
# Evidence comes from the Actions runs/jobs API only. Branch names and PR text are untrusted: only quoted, never evaluated.
set -u
set -f
here="$(cd "$(dirname "$0")" && pwd)"
start=$SECONDS
limit="${REUSE_TIMEOUT:-60}"
api_cmd="${REUSE_API:-gh api}"

# Marker steps (last steps of the jobs; a workflow test keeps these equal to the names in ci.yml and e2e.yml).
M_DB="Evidence: db full"
M_WEB="Evidence: web full"
M_ADMIN="Evidence: admin full"
M_VISUAL="Evidence: visual full"
# Jobs whose start proves a part ran (names as the jobs API shows them for the reusable workflow).
J_DB="db"; J_WEB_RE='^e2e / e2e \(shard [0-9]+/[0-9]+\)$'; J_ADMIN="e2e / admin-e2e"; J_VISUAL="e2e / visual regression"; J_AGG="e2e / e2e"
RUN_FILES='[".github/workflows/ci.yml",".github/workflows/e2e-ready.yml"]'

# shellcheck disable=SC2034 # cur_* are read through eval below
cur_web="${CUR_WEB:-true}"
# shellcheck disable=SC2034
cur_admin="${CUR_ADMIN:-true}"
# shellcheck disable=SC2034
cur_visual="${CUR_VISUAL:-true}"
# shellcheck disable=SC2034
cur_db="${CUR_DB:-true}"

# Everything below ends in `full` or the table at the end: always exit 0.
full() { printf '### Reuse of the PR pass (shadow, nothing changed)\n\nFull round: %s\n' "$1"; exit 0; }
need_time() { [ $((SECONDS - start)) -lt "$limit" ] || full "took longer than ${limit} s"; }
api() { # api <path>: the JSON answer lands in $API_OUT (not stdout: `full` must run in this shell, not a subshell)
  need_time
  # shellcheck disable=SC2086 # api_cmd is a trusted command line, split on purpose
  API_OUT="$($api_cmd "$1" 2>/dev/null)" || full "API error on $(printf '%s' "$1" | cut -d'?' -f1)"
  printf '%s' "$API_OUT" | jq -e . >/dev/null 2>&1 || full "odd or empty API answer on $(printf '%s' "$1" | cut -d'?' -f1)"
}
jqs() { local in="$1"; shift; printf '%s' "$in" | jq -r "$@" 2>/dev/null; } # jq on a string; empty on a jq error

mode="$(tr -d ' \t\r\n' < "${REUSE_MODE_FILE:-$here/reuse-mode}" 2>/dev/null || true)"
case "$mode" in
  shadow) ;;
  on) printf '### Reuse of the PR pass\n\nMode "on" is not supported in this version: nothing changed, full round.\n'; exit 0 ;;
  *) printf '### Reuse of the PR pass\n\nMode off: nothing to do.\n'; exit 0 ;;
esac

hex40='^[0-9a-f]{40}$'
repo="${REPO:-}"; sha="${SHA:-}"; before="${BEFORE:-}"
printf '%s' "$repo" | grep -Eq '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$' || full "no repository"
[ "${EVENT_NAME:-}" = push ] || full "not a push (${EVENT_NAME:-none})"
[ "${REF:-}" = refs/heads/main ] || full "not main"
[ "${RUN_ATTEMPT:-}" = 1 ] || full "second attempt: runs everything"
printf '%s' "$sha" | grep -Eq "$hex40" || full "no commit"
printf '%s' "$before" | grep -Eq "$hex40" && [ "$before" != 0000000000000000000000000000000000000000 ] || full "no previous tip (direct or first push)"
[ "$(git rev-parse --verify -q "$sha^1" 2>/dev/null)" = "$before" ] || full "the previous tip is not the first parent (forced push or odd history)"
owner="${repo%%/*}"

# 2. Exactly one merged PR has this commit as its merge commit, into main, from a branch of this repo.
api "repos/$repo/commits/$sha/pulls?per_page=100"; pulls="$API_OUT"
[ "$(jqs "$pulls" 'length')" -lt 100 ] 2>/dev/null || full "too many pull requests listed"
mine="$(jqs "$pulls" --arg s "$sha" '[.[] | select(.merge_commit_sha == $s and .merged_at != null)]')"
[ "$(jqs "$mine" 'length')" = 1 ] || full "not exactly one merged PR for this commit ($(jqs "$mine" 'length' || echo '?'))"
pr_n="$(jqs "$mine" '.[0].number')"; pr_head="$(jqs "$mine" '.[0].head.sha')"; pr_ref="$(jqs "$mine" '.[0].head.ref')"
[ "$(jqs "$mine" '.[0].base.ref')" = main ] || full "PR did not target main"
[ "$(jqs "$mine" '.[0].head.repo.full_name')" = "$repo" ] || full "PR comes from a fork"
printf '%s' "$pr_n" | grep -Eq '^[0-9]+$' || full "odd PR number"
printf '%s' "$pr_head" | grep -Eq "$hex40" || full "odd PR head"
[ -n "$pr_ref" ] && [ "$pr_ref" != null ] || full "no PR branch"
second="$(git rev-parse --verify -q "$sha^2" 2>/dev/null || true)"
if [ -n "$second" ]; then [ "$second" = "$pr_head" ] || full "merge commit whose second parent is not the PR head"; fi

# 3. The base never changed, and nobody else used this head branch.
api "repos/$repo/issues/$pr_n/timeline?per_page=100"; tl="$API_OUT"
[ "$(jqs "$tl" 'length')" -lt 100 ] 2>/dev/null || full "timeline too long to read"
[ "$(jqs "$tl" '[.[] | select(.event == "base_ref_changed" or (.event // "" | startswith("automatic_base_change")))] | length')" = 0 ] || full "the PR base was changed"
enc="$(printf '%s' "$owner:$pr_ref" | jq -sRr '@uri')"
api "repos/$repo/pulls?state=all&head=$enc&per_page=100"; same="$API_OUT"
[ "$(jqs "$same" 'length')" = 1 ] && [ "$(jqs "$same" '.[0].number')" = "$pr_n" ] || full "the branch name was used by more than one PR"

# 4. Git proof: old main tip is an ancestor of the PR head, and the trees are equal.
if ! git cat-file -e "$pr_head^{commit}" 2>/dev/null; then
  need_time
  git fetch -q --no-tags origin "refs/pull/$pr_n/head" 2>/dev/null || full "could not fetch the PR head"
  [ "$(git rev-parse FETCH_HEAD 2>/dev/null)" = "$pr_head" ] || full "fetched PR head differs from the API"
fi
git merge-base --is-ancestor "$before" "$pr_head" 2>/dev/null || full "the PR was behind main (old tip is not in the PR head)"
t_main="$(git rev-parse "$sha^{tree}" 2>/dev/null || true)"; t_head="$(git rev-parse "$pr_head^{tree}" 2>/dev/null || true)"
[ -n "$t_main" ] && [ "$t_main" = "$t_head" ] || full "main's files differ from the PR head's files"

# 5. The PR's own runs (this repo, this branch, ci.yml or e2e-ready.yml), newest first. By start time: a rerun keeps the
# run's created_at but gets a new run_started_at.
api "repos/$repo/actions/runs?head_sha=$pr_head&event=pull_request&per_page=100"; runs="$API_OUT"
[ "$(jqs "$runs" '.total_count')" = "$(jqs "$runs" '.workflow_runs | length')" ] || full "more runs than one page"
now="${REUSE_NOW:-$(date +%s)}"
cand="$(jqs "$runs" --arg h "$pr_head" --arg r "$pr_ref" --arg repo "$repo" --argjson files "$RUN_FILES" '
  [.workflow_runs[] | select(.event == "pull_request" and .head_sha == $h and .head_branch == $r
     and .repository.full_name == $repo and .head_repository.full_name == $repo and (.path as $p | $files | index($p) != null))]
  | sort_by(.run_started_at // .created_at) | reverse | .[0:12] | .[] | [.id, .status, (.conclusion // "none")] | @tsv')" || full "odd run list"
parts="db web admin visual"
for p in $parts; do eval "dec_$p=''"; done # dec_<part> is set by the first run that started it; fixed names only

while IFS="$(printf '\t')" read -r rid rstatus rconc; do
  [ -n "${rid:-}" ] || continue
  printf '%s' "$rid" | grep -Eq '^[0-9]+$' || full "odd run id"
  api "repos/$repo/actions/runs/$rid/jobs?per_page=100&filter=latest"; jobs="$API_OUT"
  [ "$(jqs "$jobs" '.total_count')" = "$(jqs "$jobs" '.jobs | length')" ] || full "more jobs than one page"
  # started = the part's job really ran (db is green with nothing run only when its "Nothing to test" step succeeded); marker = its Evidence step concluded success in the aggregate job (or db itself).
  # fresh = its oldest job finished under 24 h ago. Not the run's own time: a rerun of the failed jobs renews that and
  # keeps the older results of the others.
  facts="$(jqs "$jobs" --argjson now "$now" --arg jdb "$J_DB" --arg jweb "$J_WEB_RE" --arg jadm "$J_ADMIN" --arg jvis "$J_VISUAL" --arg jagg "$J_AGG" \
    --arg mdb "$M_DB" --arg mweb "$M_WEB" --arg madm "$M_ADMIN" --arg mvis "$M_VISUAL" '
    def ran($j): ($j.conclusion // "none") != "skipped" and ($j.steps | length) > 0;
    def mk($j; $m): [$j.steps[]? | select(.name == $m and .conclusion == "success")] | length > 0;
    def fresh($js): if ($js | length) > 0 and all($js[]; (.completed_at | type) == "string")
      then ($js | map($now - (.completed_at | fromdateiso8601)) | min >= 0 and max < 86400) else false end;
    def bit($b): if $b then "1" else "0" end;
    [.jobs[]] as $js
    | ([$js[] | select(.name == $jdb)] | .[0]) as $db
    | ([$js[] | select(.name | test($jweb))]) as $web
    | ([$js[] | select(.name == $jadm)] | .[0]) as $adm
    | ([$js[] | select(.name == $jvis)] | .[0]) as $vis
    | ([$js[] | select(.name == $jagg)] | .[0]) as $agg
    | [ (if $db != null and ran($db) and ([$db.steps[] | select(.name == "Nothing to test" and .conclusion == "success")] | length == 0) then "1" else "0" end),
        (if mk($db; $mdb) then "1" else "0" end),
        (if ($web | map(select(ran(.))) | length) > 0 then "1" else "0" end),
        (if $agg != null and mk($agg; $mweb) then "1" else "0" end),
        (if $adm != null and ran($adm) then "1" else "0" end),
        (if $agg != null and mk($agg; $madm) then "1" else "0" end),
        (if $vis != null and ran($vis) then "1" else "0" end),
        (if $agg != null and mk($agg; $mvis) then "1" else "0" end),
        bit(fresh([$db])), bit(fresh($web + [$agg])), bit(fresh([$adm, $agg])), bit(fresh([$vis, $agg])) ] | join(" ")')" || full "odd job list"
  set -- $facts
  [ $# = 12 ] || full "odd job list"
  ok=no; [ "$rstatus" = completed ] && [ "$rconc" = success ] && ok=yes
  # A newer run that was cancelled or isn't finished may have been about to test any part: no older pass counts then.
  case "$rstatus/$rconc" in completed/success|completed/failure|completed/skipped) open=no ;; *) open=yes ;; esac
  i=0
  for p in db web admin visual; do
    started="$(eval "echo \${$((i * 2 + 1))}")"; marker="$(eval "echo \${$((i * 2 + 2))}")"; fresh="$(eval "echo \${$((i + 9))}")"
    i=$((i + 1))
    eval "cur=\$dec_$p"
    [ -z "$cur" ] || continue
    [ "$started" = 1 ] || [ "$open" = yes ] || continue
    [ -z "${REUSE_REPLAY_NO_MARKERS:-}" ] || marker="$started" # replay over old runs only, which have no markers
    why="run $rid ($rstatus/$rconc)"
    if [ "$ok" != yes ]; then why="$why is not a pass"; elif [ "$marker" != 1 ]; then why="$why has no full-evidence marker"; elif [ "$fresh" != 1 ]; then why="$why is over 24 h old for this part"; fi
    if [ "$ok" = yes ] && [ "$marker" = 1 ] && [ "$fresh" = 1 ]; then eval "dec_$p=\"reuse|\$rid\""
    else eval "dec_$p=\"run|\$why\""; fi
  done
done <<EOF2
$cand
EOF2

# 6. What it would do.
printf '### Reuse of the PR pass (shadow, nothing changed)\n\nCommit %s from PR #%s, tree %s equals the PR head'\''s tree.\n\n| Part | Today | Would be | Why |\n|---|---|---|---|\n' "$(printf '%s' "$sha" | cut -c1-8)" "$pr_n" "$(printf '%s' "$t_main" | cut -c1-8)"
for p in web admin visual db; do
  cur=""; dec=""; eval "cur=\$cur_$p; dec=\$dec_$p"
  if [ "$cur" != true ]; then printf '| %s | not needed | not needed | classifier says not needed |\n' "$p"; continue; fi
  case "$dec" in
    reuse\|*) printf '| %s | runs | reused | full pass in run %s |\n' "$p" "${dec#reuse|}" ;;
    run\|*) printf '| %s | runs | runs | %s |\n' "$p" "${dec#run|}" ;;
    *) printf '| %s | runs | runs | no run of this part on the PR head |\n' "$p" ;;
  esac
done
exit 0
