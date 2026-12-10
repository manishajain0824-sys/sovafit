#!/usr/bin/env bash
# Rehearse N concurrent Claude sessions against claim.sh/lock.sh in a THROWAWAY ops dir (never ~/sovafit-ops).
#   rehearse.sh [sessions=6] [rounds=20]
# Checks: (1) same path claimed by N sessions -> exactly 1 winner, every round; (2) disjoint paths -> all win;
# (3) main-merge lock -> exactly 1 holder at a time; (4) stale claim taken over; (5) no leftover locks/temp files.
# Exit 0 only if all hold. Read-only on GitHub (--no-gh); touches nothing outside the temp dir.
set -u
N=${1:-6}; R=${2:-20}; HERE=$(cd "$(dirname "$0")" && pwd)
OPS=$(mktemp -d) || exit 1; [ -d "$OPS" ] || exit 1; export SOVAFIT_OPS_DIR="$OPS"; trap 'rm -rf "$OPS"' EXIT
C="$HERE/claim.sh"; L="$HERE/lock.sh"; fail=0
bad() { echo "FAIL: $*"; fail=1; }
# 1. contention on one path
for r in $(seq 1 "$R"); do
  rm -f "$OPS/claims.tsv"; touch "$OPS/claims.tsv"
  for s in $(seq 1 "$N"); do ( "$C" claim apps/web/x.ts --owner "s$s" --ttl 1h --no-gh >/dev/null 2>&1; echo $? > "$OPS/rc.$s" ) & done; wait
  w=$(cat "$OPS"/rc.* | grep -c '^0$'); rm -f "$OPS"/rc.*
  [ "$w" = 1 ] || bad "round $r: $w winners on one path (want 1)"
done
# 2. disjoint paths all win
rm -f "$OPS/claims.tsv"; touch "$OPS/claims.tsv"
for s in $(seq 1 "$N"); do ( "$C" claim "docs/area$s" --owner "s$s" --ttl 1h --no-gh >/dev/null 2>&1; echo $? > "$OPS/rc.$s" ) & done; wait
w=$(cat "$OPS"/rc.* | grep -c '^0$'); rm -f "$OPS"/rc.*
[ "$w" = "$N" ] || bad "disjoint: $w of $N won"
# 3. main-merge lock
for r in $(seq 1 "$R"); do
  rm -f "$OPS"/locks/main-merge.lock 2>/dev/null
  for s in $(seq 1 "$N"); do ( "$L" acquire main-merge "s$s" >/dev/null 2>&1; echo $? > "$OPS/rc.$s" ) & done; wait
  w=$(cat "$OPS"/rc.* | grep -c '^0$'); rm -f "$OPS"/rc.*; "$L" release main-merge >/dev/null 2>&1
  [ "$w" = 1 ] || bad "lock round $r: $w holders (want 1)"
done
# 4. stale takeover (ttl 0, wait, other owner claims)
rm -f "$OPS/claims.tsv"; touch "$OPS/claims.tsv"
"$C" claim lib/stale.ts --owner old --ttl 0 --no-gh >/dev/null 2>&1 || bad "setup claim failed"; sleep 2
"$C" claim lib/stale.ts --owner fresh --ttl 1h --no-gh >/dev/null 2>&1 && "$C" release lib/stale.ts --owner fresh >/dev/null 2>&1
"$C" claim lib/live.ts --owner a --ttl 1h --no-gh >/dev/null 2>&1; "$C" claim lib/live.ts --owner b --ttl 1h --no-gh >/dev/null 2>&1 && bad "live claim was taken over"
"$C" claim lib/stale.ts --owner new --ttl 1h --no-gh >/dev/null 2>&1 || bad "stale claim not taken over"
# 5. leftovers
"$L" release main-merge >/dev/null 2>&1
ls -A "$OPS/locks" 2>/dev/null | grep -E "^main-merge|^claims" >/dev/null && bad "leftover locks"
ls -A "$OPS" | grep -E '\.tmp$|\.claim\.' >/dev/null && bad "leftover temp files"
[ $fail = 0 ] && echo "rehearsal OK: $N sessions x $R rounds" || exit 1
