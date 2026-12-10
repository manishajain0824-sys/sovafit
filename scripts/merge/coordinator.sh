#!/usr/bin/env bash
# Usage: coordinator.sh [--execute] [--max N] [--repo owner/name]
# UNATTENDED merge coordinator, docs/proposals/merge-automation.md (b). DISABLED BY DEFAULT: with no enable file it prints
# "disabled" and does nothing (no gh call, no log). The owner turns it on by hand: docs/runbooks/merge-coordinator.md.
# Default is a DRY RUN (prints and logs what it WOULD merge). Only `--execute` plus the enable file merges, using
# `gh pr merge <n> --squash --match-head-commit <sha>`. Never --admin, never --auto, never a draft/hold/risky/fix-first PR.
# A PR is merged only if, re-read right before the call: open, not draft, base main, up to date (mergeStateStatus CLEAN),
# checks `check`, `db`, `e2e / e2e`, `review-record` all pass on the head, an approve Review-Record for exactly that head
# with no later fix-first on any sha, no hold label, no risky path (RISKY_RE of review-record-eval.sh + `|^"`, plus
# env/key/deploy files). One merge at a time under the `main-merge` lock; PAUSE file stops it at start and before each merge;
# an unexpected failure (gh pr merge, gh pr list or a PR read failing) writes PAUSE itself, logs `paused`, exits 2 (never in a dry run).
# State dir: $MERGE_COORD_DIR (default $SOVAFIT_OPS_DIR or ~/sovafit-ops, + /merge-coordinator): ENABLED (owner-made), PAUSE, audit.log.
# MERGE_RECORD_AUTHORS="login1,login2" (default sovafit-reviewer): the reviewer bot logins. Only their approves count; any other
# author is human: a human fix-first on any sha blocks unless a later human approve on that sha (a bot approve never clears it).
# Exit 0 ok (incl. disabled/paused), 2 usage, 3 lock held. Needs gh + jq.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); S=$(cd "$HERE/.." && pwd)
R=${BATCH_REPO:-manishajain0824-sys/sovafit}
OPS="${SOVAFIT_OPS_DIR:-$HOME/sovafit-ops}"; D="${MERGE_COORD_DIR:-$OPS/merge-coordinator}"
EXEC=0; MAXM=1
while [ $# -gt 0 ]; do case "$1" in
  --execute) EXEC=1;;
  --max) shift; MAXM=${1:-x}; [[ $MAXM =~ ^[1-3]$ ]] || { echo "coordinator: --max must be 1-3" >&2; exit 2; };;
  --repo) shift; R=${1:-}; [ -n "$R" ] || { echo "coordinator: --repo needs a value" >&2; exit 2; };;
  -h|--help) sed -n 2,14p "$0" | sed 's/^# \{0,1\}//'; exit 0;;
  *) echo "coordinator: unknown argument: $1" >&2; exit 2;; esac; shift; done

[ -f "$D/ENABLED" ] || { echo "merge coordinator is disabled (no $D/ENABLED): nothing done"; exit 0; }
[ ! -e "$D/PAUSE" ] || { echo "merge coordinator paused (kill switch $D/PAUSE): nothing done"; exit 0; }
command -v jq >/dev/null && command -v gh >/dev/null || { echo "coordinator: needs gh and jq" >&2; exit 2; }

MODE=dry-run; [ "$EXEC" = 1 ] && MODE=execute
LOG="$D/audit.log"
log() { # log <pr> <sha> <decision> <reason>
  printf '%s mode=%s pr=%s sha=%s decision=%s reason=%s\n' "$(date -u +%FT%TZ)" "$MODE" "$1" "${2:--}" "$3" "$4" >> "$LOG"
  echo "#$1 $3: $4"; }

RISKY_RE=$(sed -n "s/^RISKY_RE='\(.*\)'\$/\1/p" "$S/review-record-eval.sh")
[ -n "$RISKY_RE" ] || { echo "coordinator: cannot read RISKY_RE from review-record-eval.sh" >&2; exit 2; }
RISKY_RE="$RISKY_RE|^\""   # git quotes paths with " \\ or control chars: any quoted path counts as risky
# Never unattended on top of rule 2: secrets/keys, deploy workflows, the coordinator and review bot themselves.
NEVER_RE='(^|/)\.env|\.(pem|key|p8|p12)$|deploy-production|_deploy|^scripts/(merge|review-bot)/'

mkdir -p "$D"
if ! out=$(bash "$S/sessions/lock.sh" acquire main-merge "merge-coordinator $$"); then echo "coordinator: $out" >&2; log - - skip "main-merge lock held: $out"; exit 3; fi
trap 'bash "$S/sessions/lock.sh" release main-merge >/dev/null 2>&1 || true' EXIT

# pause_now <pr> <sha> <reason>: unexpected failure (not a normal refusal). Execute mode only: write PAUSE, log, stop (exit 2).
pause_now() {
  if [ "$EXEC" = 1 ]; then printf '%s %s\n' "$(date -u +%FT%TZ)" "$3" > "$D/PAUSE"; fi
  log "$1" "$2" paused "$3 (stopped; delete $D/PAUSE after reading audit.log to resume)"; exit 2; }

# gate <pr>: prints "<head-sha> OK" or "<head-sha> <reason>". Re-reads everything from GitHub on each call.
gate() {
  local pr=$1 v c f sha why paths
  v=$(gh pr view "$pr" -R "$R" --json number,state,isDraft,baseRefName,headRefOid,labels,comments,mergeStateStatus) || { echo "- GHERR: gh pr view failed"; return; }
  c=$(gh pr checks "$pr" -R "$R" --json name,bucket 2>/dev/null || true); [ -n "$c" ] || c='[]'
  sha=$(jq -r .headRefOid <<<"$v")
  # Files incl. renames: read-only GET, paginated; previous_filename and filename both count (old OR new path risky = risky).
  f=$(gh api "repos/$R/pulls/$pr/files?per_page=100" --paginate 2>/dev/null | jq -s 'add // []' 2>/dev/null) || f=""
  [ -n "$f" ] || { echo "$sha GHERR: cannot read PR files (gh api failed)"; return; }
  # $f can be huge (3000+ files): pass it on stdin, never as an argument (execve limit: "Argument list too long").
  v=$(printf '%s\n%s\n' "$v" "$f" | jq -s '.[0] as $v | .[1] as $f | $v | .files=[$f[]|{path:.filename},(select(.previous_filename)|{path:.previous_filename})]') || v=""
  [ -n "$v" ] || { echo "$sha GHERR: cannot read PR files (jq failed)"; return; }
  why=$(jq -r --argjson c "$c" --arg authors "${MERGE_RECORD_AUTHORS:-sovafit-reviewer}" '
    def rec($b): (.body|split("\n")[0]) as $l | select($l|startswith("Review-Record: sha=")) | {sha:($l|capture("sha=(?<s>[0-9a-f]+)").s), verdict:($l|capture(" verdict=(?<v>[a-z-]+)$").v? // ""), author:($b.author.login? // "")};
    .headRefOid as $h
    | [ .comments[]? | . as $cm | rec($cm) ] as $recs
    | ($authors|split(",")|map(select(.!=""))) as $bots
    | ($recs|to_entries|map(.value+{i:.key})) as $r
    | def isbot: .author as $a | $bots|any(.==$a);
    # approve counts only from the reviewer bot(s) or, failing that list, nobody else: humans cannot approve unattended
    ([$r[]|select(.sha==$h and .verdict=="approve" and isbot)|.i]|max) as $la
    # a human fix-first on ANY sha blocks unless a later human approve on that same sha; a bot approve never clears it
    | ([$r[]|select(.verdict=="fix-first" and (isbot|not))] | any(. as $ff | ($r|any(.sha==$ff.sha and .verdict=="approve" and (isbot|not) and .i>$ff.i))|not)) as $humanff
    | [ (if .state!="OPEN" then "not open" else empty end),
        (if .isDraft then "draft" else empty end),
        (if .baseRefName!="main" then "base is \(.baseRefName), not main" else empty end),
        (if .mergeStateStatus!="CLEAN" then "not up to date / not clean (\(.mergeStateStatus))" else empty end),
        (["check","db","e2e / e2e","review-record"][] as $n
          | ([$c[]|select(.name==$n)|.bucket]) as $b
          | if ($b|length)==0 then "required check missing: \($n)" elif ($b|all(.=="pass")) then empty else "required check not green: \($n)" end),
        (if ([.labels[]?|if type=="object" then .name else . end]|any(.=="hold" or .=="owner-hold" or .=="owner-decision")) then "hold label" else empty end),
        (if $la==null then "no approve Review-Record for current head" else empty end),
        (if $humanff then "unresolved human fix-first record" else empty end),
        (if $la!=null and ($r|any(.verdict=="fix-first" and .i>$la)) then "fix-first record after the last approve" else empty end),
        (if (.files|length)>=3000 then "3000+ files: cannot verify paths" else empty end),
        (if any(.files[]?.path; test("[[:cntrl:]\"\\\\]")) then "risky path: quoted/control-char name" else empty end) ]
    | join("; ")' <<<"$v") || { echo "$sha cannot evaluate"; return; }
  paths=$(jq -r '.files[]?.path' <<<"$v")
  local rk; rk=$(printf '%s\n' "$paths" | { grep -iE "$RISKY_RE|$NEVER_RE" || true; } | head -1)
  [ -z "$rk" ] || why="${why:+$why; }risky path $rk (owner merges by hand)"
  echo "$sha ${why:-OK}"
}

nums=$(gh pr list -R "$R" --state open --base main --json number --jq '.[].number') || pause_now - - "gh pr list failed"
ok=()
for pr in $nums; do
  [[ $pr =~ ^[0-9]+$ ]] || continue
  r=$(gate "$pr"); sha=${r%% *}; why=${r#* }
  case "$why" in GHERR:*) pause_now "$pr" "$sha" "gate could not read PR: $why";; esac
  if [ "$why" = OK ]; then ok+=("$pr"); else log "$pr" "$sha" refuse "$why"; fi
done

# Planner order (plan.jq, via batch-plan.sh --order): only PRs it also calls ready and non-risky are merged.
ordered=""
if [ ${#ok[@]} -gt 0 ]; then ordered=$(bash "$S/batch/batch-plan.sh" --order "${ok[@]}" 2>/dev/null) || ordered=""; fi
for pr in ${ok[@]+"${ok[@]}"}; do grep -q "^$pr " <<<"$ordered" || log "$pr" - refuse "planner says not ready or risky"; done

merged=0
while read -r pr sha; do
  [ -n "${pr:-}" ] || continue
  if [ "$merged" -ge "$MAXM" ]; then log "$pr" "$sha" skip "max merges per run ($MAXM) reached"; continue; fi
  if [ -e "$D/PAUSE" ]; then log "$pr" "$sha" skip "kill switch PAUSE present"; continue; fi
  [ -f "$D/ENABLED" ] || { log "$pr" "$sha" skip "enable file removed"; continue; }
  r=$(gate "$pr"); nsha=${r%% *}; why=${r#* }   # re-read right before the merge
  case "$why" in GHERR:*) pause_now "$pr" "$nsha" "gate could not read PR: $why";; esac
  if [ "$why" != OK ] || [ "$nsha" != "$sha" ]; then log "$pr" "$nsha" refuse "changed before merge: ${why/OK/head moved}"; continue; fi
  if [ "$EXEC" = 0 ]; then log "$pr" "$sha" would-merge "dry run: all gates pass"; merged=$((merged+1)); continue; fi
  if gh pr merge "$pr" -R "$R" --squash --match-head-commit "$sha" >/dev/null; then log "$pr" "$sha" merged "squash, head pinned"; merged=$((merged+1))
  else log "$pr" "$sha" failed "gh pr merge refused"; pause_now "$pr" "$sha" "gh pr merge failed"; fi
done <<<"$ordered"
echo "done: $merged $([ "$EXEC" = 1 ] && echo merged || echo would-merge), mode=$MODE"
