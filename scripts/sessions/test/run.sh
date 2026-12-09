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

# 1. race: 5 sessions claim the same file -> exactly one wins
reset; for i in 1 2 3 4 5; do ( "$C" claim apps/web/race.ts --owner "s$i" --no-gh >/dev/null 2>&1; echo $? > "$T/rc$i" ) & done; wait
wins=$(cat "$T"/rc? | grep -c '^0$'); losses=$(cat "$T"/rc? | grep -c '^1$')
ok "race: one winner" "$wins" 1; ok "race: four conflicts" "$losses" 4
ok "race: one db row" "$(grep -c . "$T/ops/claims.tsv")" 1
ok "race: lock released" "$("$T/ops/bin/lock.sh" status claims)" free

# 2. race on disjoint files: all 5 succeed, none lost
reset; for i in 1 2 3 4 5; do ( "$C" claim "apps/web/f$i.ts" --owner "s$i" --no-gh >/dev/null 2>&1 ) & done; wait
ok "disjoint: 5 rows kept" "$(grep -c . "$T/ops/claims.tsv")" 5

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
"$C" claim ../etc --owner a --no-gh >/dev/null 2>&1; ok "path traversal rejected" "$?" 2
"$C" claim /abs --owner a --no-gh >/dev/null 2>&1; ok "absolute path rejected" "$?" 2
"$T/ops/bin/lock.sh" acquire '../x' >/dev/null 2>&1; ok "lock name validated" "$?" 2
"$T/ops/bin/lock.sh" acquire migrations me >/dev/null; "$T/ops/bin/lock.sh" acquire migrations you >/dev/null 2>&1; ok "lock held -> exit 1" "$?" 1
"$T/ops/bin/lock.sh" release migrations >/dev/null

echo "sessions tests: $pass passed, $failn failed"; [ $failn = 0 ]
