#!/usr/bin/env bash
# Tests for coordinator.sh: fake gh on PATH, no network. Run: bash scripts/merge/test/run.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); M=$(cd "$HERE/.." && pwd)
command -v jq >/dev/null || { echo "missing jq"; exit 2; }
T=$(mktemp -d "${TMPDIR:-/tmp}/mc-test.XXXXXX"); trap 'rm -rf "$T"' EXIT
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "  ok   $1"; }
bad() { FAIL=$((FAIL+1)); echo "  FAIL $1"; }
has()   { if grep -qF -- "$2" <<<"$OUT"; then ok "$1"; else bad "$1 (missing: $2) -- got: $OUT"; fi; }
hasnt() { if grep -qF -- "$2" <<<"$OUT"; then bad "$1 (found: $2)"; else ok "$1"; fi; }
FAKE="$T/fake"; mkdir -p "$FAKE/bin"
cat > "$FAKE/bin/gh" <<'G'
#!/usr/bin/env bash
# fake gh: $FAKE/pr-N.json (+ .checks). `pr view N` honours $FAKE/head-N (head moved after first read). `pr merge` is logged.
echo "$*" >> "$FAKE/calls"
case "$1 $2" in
  "api repos/x/y/pulls/"*) n=$(sed -E 's|.*/pulls/([0-9]+)/files.*|\1|' <<<"$2"); jq '[.files[]|{filename:.path}+(if .previous then {previous_filename:.previous,status:"renamed"} else {} end)]' "$FAKE/pr-$n.json";;
  "pr list") [ -f "$FAKE/list-fails" ] && exit 1; for f in "$FAKE"/pr-*.json; do [ -f "$f" ] && jq -r .number "$f"; done;;
  "pr view") n=$3; [ -f "$FAKE/view-fails-$n" ] && exit 1; echo x >> "$FAKE/seen-$n"; jq 'del(.checks)' "$FAKE/pr-$n.json" | if [ -f "$FAKE/head-$n" ] && [ "$(wc -l < "$FAKE/seen-$n")" -gt 2 ]; then jq --arg h "$(cat "$FAKE/head-$n")" '.headRefOid=$h'; else cat; fi;;
  "pr checks") jq '.checks' "$FAKE/pr-$3.json";;
  "pr merge") echo "$*" >> "$FAKE/merged"; [ -f "$FAKE/merge-fails" ] && exit 1; exit 0;;
  *) echo "fake gh: refused: $*" >&2; exit 9;;
esac
G
chmod +x "$FAKE/bin/gh"; export FAKE PATH="$FAKE/bin:$PATH"
export SOVAFIT_OPS_DIR="$T/ops" MERGE_COORD_DIR="$T/ops/merge-coordinator" BATCH_REPO=x/y
D="$MERGE_COORD_DIR"

sha() { printf '%s' "$1" | md5sum 2>/dev/null | cut -c1-32 || true; }
H() { printf '%040d' "$1"; }
mkpr() { # mkpr <n> [jq-filter-to-tweak]: a fully green, approved, clean PR touching apps/web/n.ts
  local n=$1 h; h=$(H "$n")
  jq -n --argjson n "$n" --arg h "$h" '{number:$n,title:("pr "+($n|tostring)),state:"OPEN",isDraft:false,baseRefName:"main",headRefOid:$h,labels:[],mergeStateStatus:"CLEAN",
    files:[{path:("apps/web/f\($n).ts")}],
    comments:[{author:{login:"sovafit-reviewer"},body:("Review-Record: sha=\($h) reviewer=opus scope=full verdict=approve")}],
    checks:[{name:"check",bucket:"pass"},{name:"db",bucket:"pass"},{name:"e2e / e2e",bucket:"pass"},{name:"review-record",bucket:"pass"}]}' \
    | jq "${2:-.}" > "$FAKE/pr-$n.json"
}
reset() { rm -rf "$FAKE"/pr-* "$FAKE"/head-* "$FAKE"/seen-* "$FAKE/calls" "$FAKE/merged" "$FAKE/merge-fails" "$FAKE/list-fails" "$FAKE"/view-fails-* "$T/ops"; mkdir -p "$D"; touch "$D/ENABLED"; }
run() { OUT=$(bash "$M/coordinator.sh" "$@" 2>&1); RC=$?; }
nomerge() { if [ -f "$FAKE/merged" ]; then bad "$1 (gh pr merge was called)"; else ok "$1"; fi; }

echo "disabled by default"
reset; rm -f "$D/ENABLED"; mkpr 1; run --execute
has "disabled message" "disabled"; nomerge "disabled: no merge"
[ ! -f "$FAKE/calls" ] && ok "disabled: no gh call at all" || bad "disabled: gh was called"
[ ! -f "$D/audit.log" ] && ok "disabled: no log written" || bad "disabled: log written"

echo "dry run is the default"
reset; mkpr 1; run
has "dry-run would merge" "#1 would-merge"; nomerge "dry-run: no merge"
grep -q "decision=would-merge" "$D/audit.log" && ok "dry-run: audit line" || bad "dry-run: audit line"

echo "execute merges with the safe flags only"
reset; mkpr 1; run --execute
has "merged" "#1 merged"
M1=$(cat "$FAKE/merged" 2>/dev/null)
case "$M1" in *"--squash"*"--match-head-commit $(H 1)"*) ok "squash pinned to head sha";; *) bad "merge args: $M1";; esac
case "$M1" in *--admin*|*--auto*) bad "admin/auto flag used: $M1";; *) ok "no --admin / --auto";; esac
grep -q "decision=merged" "$D/audit.log" && ok "audit line for merge" || bad "audit line for merge"

echo "refusals"
refuse() { # refuse <name> <jq-tweak> <expected-reason>
  reset; mkpr 1 "$2"; run --execute; has "$1" "#1 refuse: $3"; nomerge "$1: no merge"; }
refuse "draft" '.isDraft=true' "draft"
refuse "closed" '.state="CLOSED"' "not open"
refuse "base not main" '.baseRefName="dev"' "base is dev"
refuse "behind main" '.mergeStateStatus="BEHIND"' "not up to date"
refuse "red check" '(.checks[]|select(.name=="db")|.bucket)="fail"' "required check not green: db"
refuse "cancelled check" '(.checks[]|select(.name=="e2e / e2e")|.bucket)="cancel"' "required check not green: e2e / e2e"
refuse "pending check" '(.checks[]|select(.name=="check")|.bucket)="pending"' "required check not green: check"
refuse "missing check" '.checks|=map(select(.name!="e2e / e2e"))' "required check missing: e2e / e2e"
refuse "review-record check red" '(.checks[]|select(.name=="review-record")|.bucket)="fail"' "required check not green: review-record"
refuse "no record" '.comments=[]' "no approve Review-Record"
refuse "record for old head" '.comments[0].body|=sub("sha=0+1";"sha=\("a"*40)")' "no approve Review-Record"
refuse "fix-first latest" '.comments+=[{body:("Review-Record: sha=\("0"*39)1 reviewer=opus scope=full verdict=fix-first")}]' "unresolved human fix-first"
refuse "hold label" '.labels=[{name:"hold"}]' "hold label"
refuse "owner-hold label" '.labels=[{name:"owner-hold"}]' "hold label"
refuse "migration" '.files=[{path:"supabase/migrations/20261210000000_x.sql"}]' "risky path"
refuse "workflow" '.files=[{path:".github/workflows/ci.yml"}]' "risky path"
refuse "auth path" '.files=[{path:"apps/web/src/lib/auth.ts"}]' "risky path"
refuse "billing path" '.files=[{path:"apps/web/src/billing/x.ts"}]' "risky path"
refuse "claude config" '.files=[{path:".claude/settings.json"}]' "risky path"
refuse "CLAUDE.md" '.files=[{path:"CLAUDE.md"}]' "risky path"
refuse "env file" '.files=[{path:"apps/web/.env.production"}]' "risky path"
refuse "coordinator itself" '.files=[{path:"scripts/merge/coordinator.sh"}]' "risky path"
refuse "quoted path (|^\" rule)" '.files=[{path:"\"weird\".ts"}]' "risky path"
refuse "control-char path" '.files=[{path:"a\tb.ts"}]' "risky path"
refuse "3000 files unverifiable" '.files=[range(0;3000)|{path:"apps/web/x\(.).ts"}]' "3000+ files"
refuse "rename out of migrations" '.files=[{path:"docs/x.sql",previous:"supabase/migrations/x.sql"}]' "risky path supabase/migrations/x.sql"
refuse "rename into migrations" '.files=[{path:"supabase/migrations/x.sql",previous:"docs/x.sql"}]' "risky path"
HF="Review-Record: sha=$(H 1) reviewer=me scope=full verdict=fix-first"
AP="Review-Record: sha=$(H 1) reviewer=opus scope=full verdict=approve"
refuse "approve, human fix-first, bot approve" ".comments=[{author:{login:\"sovafit-reviewer\"},body:\"$AP\"},{author:{login:\"owner\"},body:\"$HF\"},{author:{login:\"sovafit-reviewer\"},body:\"$AP\"}]" "unresolved human fix-first"
refuse "bot fix-first after approve" ".comments+=[{author:{login:\"sovafit-reviewer\"},body:\"$HF\"}]" "fix-first record after the last approve"
OTH="Review-Record: sha=$(H 9) reviewer=me scope=full verdict=fix-first"
refuse "human fix-first on other sha, then approve head" ".comments=[{author:{login:\"owner\"},body:\"$OTH\"},{author:{login:\"sovafit-reviewer\"},body:\"$AP\"}]" "unresolved human fix-first"
# a human approve after the human fix-first on that sha clears it (a bot approve alone cannot)
reset; mkpr 1 ".comments=[{author:{login:\"owner\"},body:\"$HF\"},{author:{login:\"owner\"},body:\"$AP\"},{author:{login:\"sovafit-reviewer\"},body:\"$AP\"}]"; run
has "human fix-first cleared by later human approve" "#1 would-merge"
# records only from the allowed authors when MERGE_RECORD_AUTHORS is set
reset; mkpr 1 '.comments[0].author.login="manishajain0824-sys"'; MERGE_RECORD_AUTHORS=sovafit-reviewer run --execute
has "record from non-bot author refused" "#1 refuse: no approve Review-Record"; nomerge "author: no merge"

echo "kill switch"
reset; mkpr 1; touch "$D/PAUSE"; run --execute
has "PAUSE at start" "paused"; nomerge "PAUSE at start: no merge"
[ ! -f "$FAKE/calls" ] && ok "PAUSE at start: no gh call" || bad "PAUSE at start: gh called"
# PAUSE appears mid-run: created by gh itself while the first PR is being read
reset; mkpr 1; mkpr 2
cat > "$FAKE/bin/gh-pause" <<'G'
G
rm -f "$FAKE/bin/gh-pause"
cp "$FAKE/bin/gh" "$FAKE/bin/gh.real"
cat > "$FAKE/bin/gh" <<'G'
#!/usr/bin/env bash
case "$1 $2" in "pr merge") touch "$MERGE_COORD_DIR/PAUSE";; esac
exec "$FAKE/bin/gh.real" "$@"
G
run --execute --max 3
has "first merged, then PAUSE" "#1 merged"; has "second skipped by PAUSE" "#2 skip: kill switch"
[ "$(wc -l < "$FAKE/merged" | tr -d " ")" = 1 ] && ok "only one merge after PAUSE" || bad "merges after PAUSE"
cp "$FAKE/bin/gh.real" "$FAKE/bin/gh"; rm -f "$FAKE/bin/gh.real"

echo "max merges per run"
reset; mkpr 1; mkpr 2; mkpr 3; run --execute
[ "$(wc -l < "$FAKE/merged" | tr -d " ")" = 1 ] && ok "default max is 1" || bad "default max"
has "others skipped" "skip: max merges per run"
reset; mkpr 1; mkpr 2; mkpr 3; run --execute --max 2
[ "$(wc -l < "$FAKE/merged" | tr -d " ")" = 2 ] && ok "--max 2 merges two" || bad "--max 2"
run --max 9; [ "$RC" = 2 ] && ok "--max 9 rejected" || bad "--max 9 accepted"

echo "head moves between gate and merge"
# 3rd read of the PR (final re-read) shows a new head that ALSO has a valid approve + checks: only the sha differs
H2=$(printf 'b%.0s' $(seq 40))
reset; mkpr 1 ".comments+=[{author:{login:\"sovafit-reviewer\"},body:\"Review-Record: sha=$H2 reviewer=opus scope=full verdict=approve\"}]"; echo "$H2" > "$FAKE/head-1"; run --execute
has "moved head refused" "#1 refuse: changed before merge: head moved"; nomerge "moved head: no merge"

echo "merge-failure is logged, not retried"
reset; mkpr 1; touch "$FAKE/merge-fails"; run --execute
has "failure logged" "#1 failed"

echo "auto-pause on unexpected failures"
reset; mkpr 1; mkpr 2; touch "$FAKE/merge-fails"; run --execute --max 3
[ "$RC" = 2 ] && ok "merge failure: exit 2" || bad "merge failure: exit $RC"
[ -s "$D/PAUSE" ] && ok "merge failure: PAUSE created" || bad "merge failure: no PAUSE"
grep -q "gh pr merge failed" "$D/PAUSE" 2>/dev/null && ok "PAUSE holds reason" || bad "PAUSE reason"
grep -q "decision=paused" "$D/audit.log" && ok "merge failure: paused audit line" || bad "merge failure: no paused line"
[ "$(wc -l < "$FAKE/merged" | tr -d " ")" = 1 ] && ok "merge failure: second PR not merged" || bad "merge failure: more merges"
run --execute; has "next run stays paused" "paused (kill switch"
reset; mkpr 1; touch "$FAKE/list-fails"; run --execute
[ "$RC" = 2 ] && [ -f "$D/PAUSE" ] && grep -q "decision=paused" "$D/audit.log" && ok "pr list failure: PAUSE + paused line, exit 2" || bad "pr list failure"
reset; mkpr 1; touch "$FAKE/view-fails-1"; run --execute
[ "$RC" = 2 ] && [ -f "$D/PAUSE" ] && grep -q "decision=paused" "$D/audit.log" && ok "unreadable PR: PAUSE + paused line, exit 2" || bad "unreadable PR"
nomerge "unreadable PR: no merge"
reset; mkpr 1 '.isDraft=true'; mkpr 2 '.comments=[]'; run --execute
[ ! -e "$D/PAUSE" ] && [ "$RC" = 0 ] && ok "normal refusals: no PAUSE" || bad "normal refusals paused (rc $RC)"
reset; mkpr 1; touch "$FAKE/list-fails"; run
[ ! -e "$D/PAUSE" ] && [ "$RC" = 2 ] && ok "dry run, pr list fails: no PAUSE" || bad "dry run list: PAUSE or rc $RC"
reset; mkpr 1; touch "$FAKE/view-fails-1"; run
[ ! -e "$D/PAUSE" ] && [ "$RC" = 2 ] && ok "dry run, pr view fails: no PAUSE" || bad "dry run view: PAUSE or rc $RC"
reset; mkpr 1; touch "$FAKE/merge-fails"; run
[ ! -e "$D/PAUSE" ] && ok "dry run, merge-fails flag: no PAUSE" || bad "dry run: PAUSE"

echo "main-merge lock"
reset; mkpr 1; bash "$M/../sessions/lock.sh" acquire main-merge "human train" >/dev/null; run --execute
[ "$RC" = 3 ] && ok "lock held: exit 3" || bad "lock held: exit $RC"
nomerge "lock held: no merge"; grep -q "main-merge lock held" "$D/audit.log" && ok "lock held: audit line" || bad "lock held: audit line"
bash "$M/../sessions/lock.sh" release main-merge >/dev/null
reset; mkpr 1; run --execute
[ "$(bash "$M/../sessions/lock.sh" status main-merge)" = free ] && ok "lock released after run" || bad "lock not released"

echo "never --admin/--auto anywhere in the script"
if grep -vE '^\s*#' "$M/coordinator.sh" | grep -qE -- '--admin|--auto|pr merge .*--(admin|auto)'; then bad "script contains --admin/--auto"; else ok "no --admin/--auto in code"; fi

echo "merge-train.sh wait_checks never reads empty output as green"
WT="$T/wt"; mkdir -p "$WT/bin"
cat > "$WT/bin/gh" <<'GH'
#!/usr/bin/env bash
case "$*" in
  "api "*check-runs*) echo 1 ;;
  "pr checks "*) printf '%s' "${FAKE_BUCKETS-}"; exit "${FAKE_RC:-0}" ;;
  *) echo "fake gh: refused: $*" >&2; exit 9 ;;
esac
GH
chmod +x "$WT/bin/gh"
sed -n '/^say()/p;/^die()/p;/^wait_checks()/,/^}/p' "$M/../merge-train.sh" > "$WT/fn.sh"
wt() { PATH="$WT/bin:$PATH" REPO=o/r POLL=0 FAKE_BUCKETS="$1" FAKE_RC="$2" bash -c 'source "$1"; wait_checks 5 0123456789abcdef' _ "$WT/fn.sh" 2>&1; }
for rc in 0 1 8; do
  out=$(wt "" "$rc") && bad "empty output rc $rc passed" || { case "$out" in *"no checks read"*) ok "empty output, rc $rc: stops" ;; *) bad "empty output rc $rc: wrong message: $out" ;; esac; }
done
wt "pass" 0 >/dev/null && ok "all pass: continues" || bad "all pass: stopped"
wt "pass skipping" 0 >/dev/null && ok "pass+skipping: continues" || bad "pass+skipping: stopped"
wt "fail pass" 1 >/dev/null && bad "fail passed" || ok "fail: stops"
wt "cancel" 1 >/dev/null && bad "cancel passed" || ok "cancel: stops"
wt "pass" 4 >/dev/null && bad "odd rc passed" || ok "unexpected rc: stops"

echo; echo "passed $PASS, failed $FAIL"; [ "$FAIL" = 0 ]
