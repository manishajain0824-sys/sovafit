#!/usr/bin/env bash
# Tests for claim.sh / lock.sh with a temp ops dir and a fake read-only `gh`. Run: bash scripts/sessions/test/run.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export SOVAFIT_OPS_DIR="$T/ops"; mkdir -p "$T/ops/bin" "$T/bin"; cp "$here/lock.sh" "$here/claim.sh" "$T/ops/bin/"
C="$T/ops/bin/claim.sh"; : > "$T/ops/TASKS.md"
cat > "$T/bin/gh" <<'G'
#!/usr/bin/env bash
[ "$1 $2" = "pr list" ] && { cat "$FAKE_PRS"; exit 0; }
echo "FAKE gh: write/unknown call refused: $*" >&2; exit 99
G
chmod +x "$T/bin/gh"; export PATH="$T/bin:$PATH" FAKE_PRS="$T/prs.json"; echo '[]' > "$FAKE_PRS"
pass=0; failn=0
ok() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else failn=$((failn+1)); echo "FAIL $1 (got '$2' want '$3')"; fi; }
reset() { : > "$T/ops/claims.tsv"; : > "$T/ops/TASKS.md"; echo '[]' > "$FAKE_PRS"; }

# DIAGNOSTIC: which lock primitives are exclusive on this filesystem?
prim() { # name, command run with $T/lk as target
  local dbl=0 r i; for r in $(seq 1 100); do rm -rf "$T/lk" "$T/lk.src"*; : > "$T/lk.res"; echo x > "$T/lk.src0"
    for i in 1 2 3 4 5 6; do ( eval "$2" && echo w >> "$T/lk.res" ) 2>/dev/null & done; wait
    [ "$(grep -c w "$T/lk.res")" -gt 1 ] && dbl=$((dbl+1)); done; echo "DIAG $1: double-wins $dbl of 100"; }
echo "DIAG env: $(uname -sr) fs=$(stat -f -c %T "$T" 2>/dev/null) bash $BASH_VERSION"
prim mkdir 'mkdir "$T/lk"'
prim noclobber 'set -C; echo $$ > "$T/lk"'
prim ln-hardlink 'ln "$T/lk.src0" "$T/lk"'
prim ln-symlink 'ln -s x "$T/lk"'
prim mv-n 'mkdir "$T/lk.d$BASHPID" && mv -T "$T/lk.d$BASHPID" "$T/lk" 2>/dev/null && [ ! -d "$T/lk/lk.d$BASHPID" ]'

# 1. race: 5 sessions claim the same file -> exactly one wins
reset; for i in 1 2 3 4 5; do ( "$C" claim apps/web/race.ts --owner "s$i" --no-gh >/dev/null 2>&1; echo $? > "$T/rc$i" ) & done; wait
wins=$(cat "$T"/rc? | grep -c '^0$'); losses=$(cat "$T"/rc? | grep -c '^1$')
ok "race: one winner" "$wins" 1; ok "race: four conflicts" "$losses" 4
ok "race: one db row" "$(grep -c . "$T/ops/claims.tsv")" 1
ok "race: lock released" "$("$T/ops/bin/lock.sh" status claims)" free

# 2. race on disjoint files: all 5 succeed, none lost
for round in $(seq 1 40); do   # DIAGNOSTIC: repeat to catch the CI-only flake in one run
reset; for i in 1 2 3 4 5; do ( "$C" claim "apps/web/f$i.ts" --owner "s$i" --no-gh >"$T/d$i.out" 2>&1; echo $? > "$T/d$i.rc" ) & done; wait
ok "disjoint: 5 rows kept" "$(grep -c . "$T/ops/claims.tsv")" 5
if [ "$(grep -c . "$T/ops/claims.tsv")" != 5 ]; then   # say which claim failed and why
  for i in 1 2 3 4 5; do echo "  claim s$i f$i.ts: exit $(cat "$T/d$i.rc" 2>/dev/null || echo '?') row=$(grep -c "f$i.ts" "$T/ops/claims.tsv") out: $(tr '\n' ' ' < "$T/d$i.out")"; done
  echo "  lock.log:"; sed 's/^/    /' "$T/ops/lock.log" 2>&1; for i in 1 2 3 4 5; do echo "  s$i pid?"; done >/dev/null; echo "  claims.tsv:"; sed 's/^/    /' "$T/ops/claims.tsv"; echo "  ops dir:"; ls -la "$T/ops" "$T/ops/locks" 2>&1 | sed 's/^/    /'
  echo "  (round $round)"; break
fi
done

# 3. dir vs file overlap, same owner allowed, sibling prefix not an overlap
reset; "$C" claim apps/web --owner a --no-gh >/dev/null
"$C" claim apps/web/x.ts --owner b --no-gh >/dev/null 2>&1; ok "dir claim blocks file" "$?" 1
"$C" claim apps/web/x.ts --owner a --no-gh >/dev/null 2>&1; ok "same owner ok" "$?" 0
"$C" claim apps/webby --owner b --no-gh >/dev/null 2>&1; ok "apps/webby is not under apps/web" "$?" 0
"$C" claim apps --owner b --no-gh >/dev/null 2>&1; ok "parent dir blocked" "$?" 1

# 4. stale TTL: expired claim is flagged, then taken over
reset; "$C" claim docs/a.md --owner old --ttl 1m --no-gh >/dev/null
awk -F'\t' -v OFS='\t' '{$3=1; print}' "$T/ops/claims.tsv" > "$T/x" && mv "$T/x" "$T/ops/claims.tsv"
ok "status flags STALE" "$("$C" status | cut -c1-5)" STALE
ok "check ignores stale" "$("$C" check docs/a.md --no-gh >/dev/null; echo $?)" 0
out=$("$C" claim docs/a.md --owner new --no-gh); ok "takeover ok" "$?" 0
grep -q "dropped stale claim: docs/a.md (old" <<<"$out"; ok "takeover reports stale drop" "$?" 0
ok "only new owner remains" "$(cut -f2 "$T/ops/claims.tsv")" new
"$C" claim docs/b.md --owner new --ttl 1m --no-gh >/dev/null; awk -F'\t' -v OFS='\t' '$1=="docs/b.md"{$3=1}1' "$T/ops/claims.tsv" > "$T/x" && mv "$T/x" "$T/ops/claims.tsv"
ok "gc removes stale only" "$("$C" gc)" "removed 1 stale claim(s)"
"$C" renew docs/a.md --owner new --ttl 2h >/dev/null; ok "renew ok" "$?" 0
"$C" claim x --owner o --ttl 5x --no-gh >/dev/null 2>&1; ok "bad ttl rejected" "$?" 2
"$C" claim x --owner o --ttl abch --no-gh >/dev/null 2>&1; ok "non-numeric ttl exits 2" "$?" 2
"$C" claim x --owner o --ttl h --no-gh >/dev/null 2>&1; ok "empty ttl number exits 2" "$?" 2

# 5. open-PR overlap via read-only gh
reset; echo '[{"number":42,"files":[{"path":"apps/web/app/p.tsx"}]}]' > "$FAKE_PRS"
out=$("$C" claim apps/web/app --owner a 2>&1); ok "PR overlap exit 3" "$?" 3
grep -q "PR#42 apps/web/app/p.tsx" <<<"$out"; ok "PR overlap names the PR" "$?" 0
ok "nothing claimed on PR overlap" "$(grep -c . "$T/ops/claims.tsv")" 0
"$C" claim apps/web/app --owner a --allow-pr-overlap >/dev/null 2>&1; ok "override works" "$?" 0
"$C" claim packages/shared --owner b >/dev/null 2>&1; ok "no overlap, claims" "$?" 0
echo 'garbage' > "$FAKE_PRS"; "$C" claim docs/z.md --owner c >/dev/null 2>&1; ok "gh output broken -> warn, proceed" "$?" 0

# 6. release: owner only, --all, TASKS.md mirror cleaned, validation
reset; "$C" claim a/b.ts --owner a --no-gh --task "do thing" >/dev/null
grep -q 'do thing — a' "$T/ops/TASKS.md"; ok "TASKS.md line added" "$?" 0
"$C" release a/b.ts --owner z >/dev/null 2>&1; ok "non-owner cannot release" "$?" 1
"$C" release a/b.ts --owner z --force >/dev/null 2>&1; ok "--force releases" "$?" 0
"$C" claim a/b.ts --owner a --no-gh >/dev/null; "$C" release --all --owner a >/dev/null; ok "release --all" "$(grep -c . "$T/ops/claims.tsv")" 0
ok "TASKS.md line removed" "$(grep -c 'claim:a' "$T/ops/TASKS.md")" 0
# partial release: the owner still has a claim, so its mirror line must stay
reset; "$C" claim p/one.ts --owner a --no-gh --task "t1" >/dev/null; "$C" claim p/two.ts --owner a --no-gh --task "t2" >/dev/null
"$C" release p/one.ts --owner a >/dev/null; ok "partial release keeps other claim" "$(cut -f1 "$T/ops/claims.tsv")" p/two.ts
ok "partial release keeps mirror line" "$(grep -c 'claim:a' "$T/ops/TASKS.md")" 2
"$C" release p/two.ts --owner a >/dev/null; ok "last release drops mirror" "$(grep -c 'claim:a' "$T/ops/TASKS.md")" 0
# regex metacharacters in path/owner are matched literally
reset; "$C" claim 'a+b.ts' --owner 'o.w' --no-gh >/dev/null; "$C" claim 'aab.ts' --owner 'oXw' --no-gh >/dev/null
"$C" claim 'a+b.ts' --owner 'o.w' --no-gh >/dev/null; ok "re-claim replaces own row only" "$(grep -c . "$T/ops/claims.tsv")" 2
"$C" release 'a+b.ts' --owner 'o.w' >/dev/null; ok "release is literal match" "$(cut -f1 "$T/ops/claims.tsv")" aab.ts
# no temp files left behind
ok "no temp files left" "$(ls -a "$T/ops" | grep -c '^\.claim\.')" 0
# missing jq warns on stderr
reset; echo '[{"number":1,"files":[{"path":"q.ts"}]}]' > "$FAKE_PRS"; mkdir -p "$T/nojq"; for b in bash env date mktemp awk grep sed cut tr mv rm mkdir cat sleep dirname head touch stat; do p=$(command -v $b) && ln -sf "$p" "$T/nojq/$b"; done; ln -sf "$T/bin/gh" "$T/nojq/gh"
err=$(PATH="$T/nojq" "$C" claim q.ts --owner a 2>&1 >/dev/null); grep -q "jq missing" <<<"$err"; ok "missing jq warns" "$?" 0
"$C" claim ../etc --owner a --no-gh >/dev/null 2>&1; ok "path traversal rejected" "$?" 2
"$C" claim /abs --owner a --no-gh >/dev/null 2>&1; ok "absolute path rejected" "$?" 2
"$T/ops/bin/lock.sh" acquire '../x' >/dev/null 2>&1; ok "lock name validated" "$?" 2
"$T/ops/bin/lock.sh" acquire migrations me >/dev/null; "$T/ops/bin/lock.sh" acquire migrations you >/dev/null 2>&1; ok "lock held -> exit 1" "$?" 1
"$T/ops/bin/lock.sh" release migrations >/dev/null

# temp files are removed by the EXIT trap when a command fails midway (TASKS.md is a dir -> mirror mv fails)
reset; "$C" claim t/x.ts --owner a --no-gh >/dev/null; mkdir -p "$T/fm"; printf '#!/bin/sh\nfor a; do last=$a; done\ncase "$last" in *TASKS.md) exit 1;; esac\nexec /bin/mv "$@"\n' > "$T/fm/mv"; chmod +x "$T/fm/mv"
PATH="$T/fm:$PATH" "$C" release t/x.ts --owner a >/dev/null 2>&1; ok "failing release exits non-zero" "$([ $? != 0 ] && echo y)" y
ok "failure leaves no temp file" "$(ls -a "$T/ops" | grep -c '^\.claim\.')" 0
# --branch with tab/newline is sanitised (one row, 5 fields)
reset; "$C" claim t/y.ts --owner a --no-gh --branch "$(printf 'x\ty\nz')" >/dev/null; ok "branch sanitised" "$(awk -F'\t' '{print NF}' "$T/ops/claims.tsv")" 5
# backslash in owner is matched literally
reset; "$C" claim t/z.ts --owner 'a\nb' --no-gh >/dev/null; "$C" claim t/z.ts --owner 'a\nb' --no-gh >/dev/null; ok "backslash owner single row" "$(grep -c . "$T/ops/claims.tsv")" 1
# ops lock unavailable: claim still succeeds (rc 0), warns, mirror skipped
if [ -x /usr/bin/lockf ]; then reset; /usr/bin/lockf -t 5 "$T/ops/.status.lock" sleep 4 & sleep 0.5
  err=$(SOVAFIT_LOCK_TIMEOUT=1 "$C" claim t/l.ts --owner a --no-gh 2>&1 >/dev/null); ok "lock timeout -> rc 0" "$?" 0
  grep -q "could not get ops lock" <<<"$err"; ok "lock timeout warns" "$?" 0
  ok "claim recorded despite lock timeout" "$(grep -c . "$T/ops/claims.tsv")" 1; wait; fi
# lock.sh age: GNU `stat -c` first, garbage from `stat -f` ignored
mkdir -p "$T/fs"; printf '#!/bin/sh\n[ "$1" = "-c" ] && { echo 1000; exit 0; }\necho "File: garbage"; exit 0\n' > "$T/fs/stat"; chmod +x "$T/fs/stat"
"$T/ops/bin/lock.sh" acquire stl me >/dev/null; ok "stale lock via stat -c" "$(PATH="$T/fs:$PATH" "$T/ops/bin/lock.sh" status stl | grep -c STALE)" 1; "$T/ops/bin/lock.sh" release stl >/dev/null

echo "sessions tests: $pass passed, $failn failed"; [ $failn = 0 ]
