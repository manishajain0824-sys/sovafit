#!/usr/bin/env bash
# Tests for build-batch.sh: local bare repo as "origin" + a fake gh on PATH. No network. Run: bash scripts/batch/test/build.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); B=$(cd "$HERE/.." && pwd)
command -v jq >/dev/null || { echo "missing jq"; exit 2; }
T=$(mktemp -d "${TMPDIR:-/tmp}/bb-test.XXXXXX"); trap 'rm -rf "$T"' EXIT
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "  ok   $1"; }
bad() { FAIL=$((FAIL+1)); echo "  FAIL $1"; }
has()   { if grep -qF -- "$2" <<<"$OUT"; then ok "$1"; else bad "$1 (missing: $2) -- got: $OUT"; fi; }
hasnt() { if grep -qF -- "$2" <<<"$OUT"; then bad "$1 (found: $2)"; else ok "$1"; fi; }
git config --global --get user.name >/dev/null 2>&1 || export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
export GIT_CONFIG_NOSYSTEM=1
FAKE="$T/fake"; mkdir -p "$FAKE/bin"
cat > "$FAKE/bin/gh" <<'G'
#!/usr/bin/env bash
# fake gh: reads $FAKE/pr-N.json; `pr view N --json headRefOid` honours $FAKE/recheck-N; logs `pr create`; refuses everything else
case "$1 $2" in
  "pr view") n=$3
    if [ "$7" = headRefOid ]; then if [ -f "$FAKE/recheck-$n" ]; then cat "$FAKE/recheck-$n"; else jq -r .headRefOid "$FAKE/pr-$n.json"; fi
    else jq 'del(.checks)' "$FAKE/pr-$n.json"; fi;;
  "pr checks") jq '.checks' "$FAKE/pr-$3.json";;
  "pr create") echo "$*" >> "$FAKE/created";;
  *) echo "fake gh: refused: $*" >&2; exit 9;;
esac
G
chmod +x "$FAKE/bin/gh"; export FAKE PATH="$FAKE/bin:$PATH"
export SOVAFIT_OPS_DIR="$T/ops" BATCH_REPO=x/y TMPDIR="$T"

new_repo() { # fresh bare origin + a clone at $T/work with one commit on main
  rm -rf "$T/origin.git" "$T/work" "$T/seed" "$FAKE"/pr-* "$FAKE"/recheck-* "$FAKE/created" "$T/ops"
  git init -q --bare -b main "$T/origin.git"; git clone -q "$T/origin.git" "$T/seed" 2>/dev/null
  ( cd "$T/seed" && git checkout -q -b main 2>/dev/null; mkdir -p apps/web docs; echo base > apps/web/base.ts; echo "a" > apps/web/shared.ts
    git add -A && git commit -qm base && git push -q origin main )
  git clone -q "$T/origin.git" "$T/work"
}
mkpr() { # mkpr <n> <path> <content> [planner-path]: branch off main, push as refs/pull/n/head, write fake PR json
  local n=$1 path=$2 content=$3 pp=${4:-$2} sha
  ( cd "$T/seed" && git checkout -q -B "pr$n" main && mkdir -p "$(dirname "$path")" && printf '%s\n' "$content" > "$path" && git add -A && git commit -qm "pr $n" \
    && git push -q -f origin "pr$n:refs/pull/$n/head" )
  sha=$(git -C "$T/seed" rev-parse "pr$n")
  jq -n --argjson n "$n" --arg sha "$sha" --arg p "$pp" '{number:$n,title:"pr \($n)",state:"OPEN",isDraft:false,baseRefName:"main",headRefOid:$sha,labels:[],files:[{path:$p}],
    comments:[{body:"Review-Record: sha=\($sha) reviewer=opus scope=scoped verdict=approve"}],checks:[{name:"check",bucket:"pass"},{name:"review-record",bucket:"pass"}]}' > "$FAKE/pr-$n.json"
}
run() { OUT=$(cd "$T/work" && bash "$B/build-batch.sh" "$@" 2>&1); RC=$?; }

echo "compatible PRs merge, in planner order, dry run leaves nothing"
new_repo; mkpr 1 apps/web/one.ts one; mkpr 2 apps/web/two.ts two; mkpr 3 docs/three.md three
run 1 2 3
[ $RC = 0 ] && ok "rc 0" || bad "rc $RC: $OUT"
has "members line" "Batch-Members: #1@$(jq -r .headRefOid "$FAKE/pr-1.json") #2@$(jq -r .headRefOid "$FAKE/pr-2.json") #3@$(jq -r .headRefOid "$FAKE/pr-3.json")"
has "says dry run" "DRY RUN"
[ -z "$(git -C "$T/work" branch --list 'batch/*')" ] && ok "dry run removes local branch" || bad "local branch left"
[ -z "$(git -C "$T/origin.git" branch --list 'batch/*')" ] && ok "dry run pushes nothing" || bad "pushed in dry run"
bash "$B/../sessions/lock.sh" status main-merge | grep -q free && ok "lock released" || bad "lock left held"
[ -z "$(git -C "$T/work" worktree list | grep build-batch)" ] && ok "temp worktree removed" || bad "worktree left"

echo "push builds exact shape: 2-parent merges, exact member heads, base = main tip"
run --push 1 2 3
[ $RC = 0 ] && ok "push rc 0" || bad "push rc $RC: $OUT"
BR=$(git -C "$T/origin.git" branch --list 'batch/*' | tr -d ' *'); [ -n "$BR" ] && ok "branch pushed ($BR)" || bad "no branch pushed"
case "$BR" in batch/$(date +%Y%m%d)-1) ok "branch name";; *) bad "branch name $BR";; esac
M=$(git -C "$T/origin.git" rev-parse main)
[ "$(git -C "$T/origin.git" rev-list --first-parent --count "$M..$BR")" = 3 ] && ok "3 merge commits on first-parent path" || bad "merge count"
[ "$(git -C "$T/origin.git" rev-list --min-parents=2 --count "$M..$BR")" = 3 ] && ok "all are 2-parent merges" || bad "non-merge commits"
for n in 1 2 3; do git -C "$T/origin.git" merge-base --is-ancestor "$(jq -r .headRefOid "$FAKE/pr-$n.json")" "$BR" && ok "member #$n head is ancestor" || bad "#$n head not ancestor"; done
[ "$(git -C "$T/origin.git" rev-parse "$BR~3")" = "$M" ] && ok "starts at main tip" || bad "not from main tip"
run --push --open-pr 1; has "second batch gets -2" "batch/$(date +%Y%m%d)-2"
grep -q "pr create.*--base main" "$FAKE/created" && grep -q "Batch-Members: #1@" "$FAKE/created" && ok "PR opened with Batch-Members" || bad "pr create: $(cat "$FAKE/created" 2>/dev/null)"
run --open-pr 1; [ $RC = 2 ] && ok "--open-pr alone refused" || bad "--open-pr alone rc $RC"

echo "conflict dropped, never resolved"
new_repo; mkpr 1 apps/web/shared.ts one; mkpr 2 apps/web/shared.ts two; mkpr 3 apps/web/three.ts three
run 1 2 3
has "keeps #1" "#1@"; has "drops #2" "#2: merge conflict"; has "keeps #3" "#3@"
hasnt "members omit #2" "#2@"

echo "risky refused (planner view and real diff)"
new_repo; mkpr 1 apps/web/one.ts one; mkpr 2 supabase/migrations/20260101000000_x.sql "select 1"
run 1 2; has "planner-risky #2 not batched" "#2: not ready or risky per planner"; hasnt "members omit #2" "#2@"
mkpr 3 .github/workflows/x.yml "on: push" apps/web/innocent.ts
run 1 3; has "real-diff risky #3 dropped" "#3: risky path .github/workflows/x.yml"; hasnt "members omit #3" "#3@"
mkpr 4 scripts/foo.sh "echo" docs/ok.md; run 4; has "scripts/ is risky too" "risky path scripts/foo.sh"; [ $RC = 1 ] && ok "only-risky: rc 1, no batch" || bad "rc $RC"

mkpr 5 "scripts/é.sh" "echo" docs/ok2.md; run 5; has "non-ASCII risky path caught" "risky path scripts/é.sh"
mkpr 6 'apps/web/a"b.ts' "x" docs/ok3.md; run 6; has "quote in path treated as risky" "risky path"
echo "regex unreadable: refuse, never treat PRs as safe"
new_repo; mkpr 1 apps/web/one.ts one
mkdir -p "$T/fs/scripts" && cp -R "$B" "$T/fs/scripts/batch" && cp -R "$B/../sessions" "$T/fs/scripts/sessions" && grep -v '^RISKY_RE=' "$B/../review-record-eval.sh" > "$T/fs/scripts/review-record-eval.sh"
OUT=$(cd "$T/work" && bash "$T/fs/scripts/batch/build-batch.sh" 1 2>&1); RC=$?
[ $RC = 2 ] && ok "rc 2 when RISKY_RE unreadable" || bad "rc $RC: $OUT"; has "says why" "cannot read RISKY_RE"
[ -z "$(git -C "$T/work" branch --list 'batch/*')" ] && ok "no branch built" || bad "built without a risky list"
rm -rf "$T/fs"
echo "regex invalid: refuse, never treat PRs as safe"
mkdir -p "$T/fs/scripts" && cp -R "$B" "$T/fs/scripts/batch" && cp -R "$B/../sessions" "$T/fs/scripts/sessions" && sed "s/^RISKY_RE=.*/RISKY_RE='a('/" "$B/../review-record-eval.sh" > "$T/fs/scripts/review-record-eval.sh"
OUT=$(cd "$T/work" && bash "$T/fs/scripts/batch/build-batch.sh" 1 2>&1); RC=$?
[ $RC = 2 ] && ok "rc 2 when RISKY_RE invalid" || bad "rc $RC: $OUT"; has "says why" "not a valid regex"
[ -z "$(git -C "$T/work" branch --list 'batch/*')" ] && ok "no branch built" || bad "built with a broken risky list"
rm -rf "$T/fs"
echo "not ready (cancelled, no record) refused"
new_repo; mkpr 1 apps/web/one.ts one; mkpr 2 apps/web/two.ts two; mkpr 3 apps/web/three.ts three
jq '.checks+=[{"name":"e2e","bucket":"cancel"}]' "$FAKE/pr-2.json" > "$T/x" && mv "$T/x" "$FAKE/pr-2.json"
jq '.comments=[]' "$FAKE/pr-3.json" > "$T/x" && mv "$T/x" "$FAKE/pr-3.json"
run 1 2 3; has "cancelled #2 dropped" "#2: not ready"; has "unrecorded #3 dropped" "#3: not ready"; has "#1 kept" "#1@"

echo "stale head refused"
new_repo; mkpr 1 apps/web/one.ts one; mkpr 2 apps/web/two.ts two
# case A: PR head moved after planning (planner sha != fetched ref)
( cd "$T/seed" && git checkout -q pr2 && echo more >> apps/web/two.ts && git commit -qam more && git push -q -f origin pr2:refs/pull/2/head )
run 1 2; has "moved head dropped at build" "#2: head is not"; hasnt "members omit #2" "#2@"
# case B: head moves between build and push
new_repo; mkpr 1 apps/web/one.ts one; mkpr 2 apps/web/two.ts two
echo cccccccccccccccccccccccccccccccccccccccc > "$FAKE/recheck-2"
run --push 1 2; [ $RC = 1 ] && ok "push aborted rc 1" || bad "rc $RC"; has "names the moved PR" "ABORT, #2 head moved"
[ -z "$(git -C "$T/origin.git" branch --list 'batch/*')" ] && ok "nothing pushed" || bad "pushed despite stale head"
# case C: main moved BEFORE the build is simply the new base
new_repo; mkpr 1 apps/web/one.ts one
( cd "$T/seed" && git checkout -q main && echo x > docs/x.md && git add -A && git commit -qm x && git push -q origin main )
OUT=$(cd "$T/work" && bash "$B/build-batch.sh" --push 1 2>&1); RC=$?; [ $RC = 0 ] && ok "main moved before build is fine" || bad "rc $RC $OUT"

echo "lock held refused"
new_repo; mkpr 1 apps/web/one.ts one
bash "$B/../sessions/lock.sh" acquire main-merge "human train" >/dev/null
run 1; [ $RC = 3 ] && ok "rc 3" || bad "rc $RC"; has "says HELD" "HELD main-merge"
[ -z "$(git -C "$T/work" branch --list 'batch/*')" ] && ok "no branch built" || bad "built while locked"
bash "$B/../sessions/lock.sh" status main-merge | grep -q "human train" && ok "other holder's lock untouched" || bad "lock stolen/released"

echo "max 8"
new_repo; for n in 1 2 3 4 5 6 7 8 9 10; do mkpr $n apps/web/f$n.ts "v$n"; done
run 1 2 3 4 5 6 7 8 9 10
[ "$(grep -o '#[0-9]*@' <<<"$OUT" | sort -u | wc -l | tr -d ' ')" = 8 ] && ok "exactly 8 members" || bad "member count: $OUT"
has "#9 over max" "#9: over the max of 8"; has "#10 over max" "#10: over the max of 8"
run --max 9 1; [ $RC = 2 ] && ok "--max 9 refused" || bad "--max 9 rc $RC"

echo "read-only guarantee: no merge/approve/api verbs"
OUT=$(grep -nE 'gh (pr (merge|comment|edit|review|close|ready)|api|issue|label)|--admin|-X (POST|PUT|PATCH|DELETE)|update-branch|post-review-records|push (-f|--force)|force-with-lease' "$B/build-batch.sh" | grep -v '^[0-9]*:#')
hasnt "no forbidden commands in code" ":"
echo "build-batch tests: $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
