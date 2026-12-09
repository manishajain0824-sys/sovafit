#!/usr/bin/env bash
# Claim files/areas so parallel Claude sessions don't collide. Built on lock.sh (atomic hard link).
#   claim.sh claim <path>... --owner NAME [--ttl 4h] [--branch B] [--task TEXT] [--allow-pr-overlap] [--no-gh]
#   claim.sh release (<path>...|--all) --owner NAME [--force]
#   claim.sh renew <path>... --owner NAME [--ttl 4h]
#   claim.sh status | check <path>... | gc
# Paths are repo-relative files or dirs; a dir claim covers everything under it.
# Exit: 0 ok, 1 claim conflict (live claim by another owner), 3 open-PR overlap, 2 usage.
# Read-only GitHub only (`gh pr list`). State: $OPS/claims.tsv (guarded by lock "claims"), mirrored in $OPS/TASKS.md.
set -eu
OPS="${SOVAFIT_OPS_DIR:-$HOME/sovafit-ops}"; export SOVAFIT_OPS_DIR="$OPS"
HERE=$(cd "$(dirname "$0")" && pwd); LOCK="$HERE/lock.sh"
DB="$OPS/claims.tsv"; TASKS="$OPS/TASKS.md"; mkdir -p "$OPS"; touch "$DB"
die() { echo "$*" >&2; exit 2; }
now() { date +%s; }
norm() { local p="$1"; p="${p#./}"; while [ "${p%/}" != "$p" ]; do p="${p%/}"; done
  case "$p" in ""|/*|..|../*|*/../*|*/..|*[!A-Za-z0-9._/@+-]*) die "bad path: $1 (repo-relative, no spaces or ..)";; esac; echo "$p"; }
ttl_s() { local n="${1%[mhd]}"; case "$n" in ""|*[!0-9]*) die "bad ttl: $1 (e.g. 90m, 4h, 1d)";; esac
  case "$1" in *m) echo $(( n * 60 ));; *h) echo $(( n * 3600 ));; *d) echo $(( n * 86400 ));; *) echo "$n";; esac; }
overlap() { [ "$1" = "$2" ] || case "$1/" in "$2"/*) return 0;; esac; case "$2/" in "$1"/*) return 0;; esac; return 1; }
held=0; tmpfiles=""
cleanup() { [ -z "$tmpfiles" ] || rm -f $tmpfiles; [ $held = 0 ] || "$LOCK" release claims >/dev/null 2>&1 || true; }
trap cleanup EXIT
# temp files live in $OPS (same filesystem as the targets) so mv is an atomic rename; removed on exit
# sets global MK (not echoed: a $(...) subshell would lose the tmpfiles update and the trap would clean nothing)
MK=""; mktmp() { MK=$(mktemp "$OPS/.claim.XXXXXX"); tmpfiles="$tmpfiles $MK"; }
lock() { local i=0; until "$LOCK" acquire claims "claim.sh $$" >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 100 ] && die "claims lock busy (if stuck: lock.sh release claims)"; sleep 0.1; done; held=1; }
# Run a command holding the same lock as status-update.sh (lockf on $OPS/.status.lock); plain run where lockf is absent.
with_ops_lock() { if [ -x /usr/bin/lockf ]; then ( exec 9>"$OPS/.status.lock"; /usr/bin/lockf -s -t "${SOVAFIT_LOCK_TIMEOUT:-30}" 9 || { echo "warn: could not get ops lock, TASKS.md mirror not updated (claims.tsv is correct)" >&2; exit 0; }; "$@" ); else "$@"; fi; }
drop_mirror() { grep -vF "[claim:$1]" "$TASKS" > "$2" || true; mv "$2" "$TASKS"; }
fmt() { date -r "$1" '+%F %H:%M' 2>/dev/null || date -d "@$1" '+%F %H:%M'; }

cmd="${1:-}"; [ $# -gt 0 ] && shift
paths=(); owner=""; ttl=4h; branch="-"; task="-"; allowpr=0; nogh=0; force=0; all=0
while [ $# -gt 0 ]; do case "$1" in
  --owner) owner="${2:?}"; shift 2;; --ttl) ttl="${2:?}"; shift 2;; --branch) branch="${2:?}"; shift 2;;
  --task) task="${2:?}"; shift 2;; --allow-pr-overlap) allowpr=1; shift;; --no-gh) nogh=1; shift;;
  --force) force=1; shift;; --all) all=1; shift;; -*) die "unknown flag $1";; *) paths+=("$(norm "$1")"); shift;; esac; done
clean() { printf '%s' "$1" | tr '\t\n' '  '; }
need_owner() { [ -n "$owner" ] || die "--owner required"; owner=$(clean "$owner"); task=$(clean "$task"); branch=$(clean "$branch"); }

# stdout: "PR#<n> <path-it-touches>" lines for open PRs touching any of $@ (read-only gh)
pr_overlaps() {
  command -v gh >/dev/null 2>&1 || { echo "warn: gh missing, PR overlap not checked" >&2; return 0; }
  command -v jq >/dev/null 2>&1 || { echo "warn: jq missing, PR overlap not checked" >&2; return 0; }
  local json; json=$(gh pr list --state open --limit 100 --json number,files 2>/dev/null) || { echo "warn: gh failed, PR overlap not checked" >&2; return 0; }
  local want f n; while IFS=$'\t' read -r n f; do for want in "$@"; do overlap "$want" "$f" && echo "PR#$n $f"; done; done \
    < <(printf '%s' "$json" | jq -r '.[] | .number as $n | .files[]? | [$n, .path] | @tsv')
}

case "$cmd" in
  claim) [ ${#paths[@]} -gt 0 ] || die "no paths"; need_owner; secs=$(ttl_s "$ttl")
    lock; t=$(now); mktmp; tmp=$MK; stale=""; conflicts=""
    while IFS=$'\t' read -r p o exp b k; do [ -n "$p" ] || continue
      hit=0; for w in "${paths[@]}"; do overlap "$w" "$p" && hit=1; done
      if [ $hit = 1 ] && [ "$o" != "$owner" ]; then
        if [ "$exp" -le "$t" ]; then stale="$stale  dropped stale claim: $p ($o, expired $(fmt "$exp"))
"; continue; else conflicts="$conflicts  $p held by $o until $(fmt "$exp") (branch $b)
"; fi; fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$exp" "$b" "$k" >> "$tmp"; done < "$DB"
    if [ -n "$conflicts" ]; then rm -f "$tmp"; printf 'CONFLICT, nothing claimed:\n%s' "$conflicts"; exit 1; fi
    if [ $nogh = 0 ] && [ $allowpr = 0 ]; then ov=$(pr_overlaps "${paths[@]}" || true)
      if [ -n "$ov" ]; then rm -f "$tmp"; printf 'PR OVERLAP, nothing claimed (coordinate with the PR owner, or --allow-pr-overlap):\n%s\n' "$(echo "$ov" | sed 's/^/  /')"; exit 3; fi; fi
    exp=$(( t + secs ))
    for w in "${paths[@]}"; do mktmp; t2=$MK; W="$w" O="$owner" awk -F'\t' '!($1==ENVIRON["W"] && $2==ENVIRON["O"])' "$tmp" > "$t2"; mv "$t2" "$tmp"
      printf '%s\t%s\t%s\t%s\t%s\n' "$w" "$owner" "$exp" "$branch" "$task" >> "$tmp"; done
    mv "$tmp" "$DB"; [ -z "$stale" ] || printf '%s' "$stale"
    with_ops_lock sh -c 'printf -- "- [ ] %s — %s — %s — %s [claim:%s]\n" "$1" "$2" "$3" "$4" "$2" >> "$5"' _ "$task" "$owner" "$branch" "${paths[*]}" "$TASKS"
    echo "claimed ${paths[*]} for $owner until $(fmt "$exp")";;
  renew) [ ${#paths[@]} -gt 0 ] || die "no paths"; need_owner; secs=$(ttl_s "$ttl"); lock; exp=$(( $(now) + secs )); mktmp; tmp=$MK; n=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue
      for w in "${paths[@]}"; do [ "$w" = "$p" ] && [ "$o" = "$owner" ] && { e=$exp; n=$((n+1)); }; done
      printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$e" "$b" "$k" >> "$tmp"; done < "$DB"
    mv "$tmp" "$DB"; [ $n -gt 0 ] || { echo "nothing to renew for $owner"; exit 1; }; echo "renewed $n claim(s) until $(fmt "$exp")";;
  release) need_owner; [ $all = 1 ] || [ ${#paths[@]} -gt 0 ] || die "paths or --all"; lock; mktmp; tmp=$MK; n=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue; drop=0
      if [ $all = 1 ]; then [ "$o" = "$owner" ] && drop=1; else for w in "${paths[@]}"; do [ "$w" = "$p" ] && { [ "$o" = "$owner" ] || [ $force = 1 ]; } && drop=1; done; fi
      if [ $drop = 1 ]; then n=$((n+1)); else printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$e" "$b" "$k" >> "$tmp"; fi; done < "$DB"
    mv "$tmp" "$DB"
    if ! O="$owner" awk -F'\t' '$2==ENVIRON["O"]{f=1} END{exit !f}' "$DB" && [ -f "$TASKS" ]; then { mktmp; with_ops_lock drop_mirror "$owner" "$MK"; }; fi
    [ $n -gt 0 ] || { echo "nothing released (not yours? use --force)"; exit 1; }; echo "released $n claim(s)";;
  gc) lock; t=$(now); mktmp; tmp=$MK; n=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue
      if [ "$e" -le "$t" ]; then n=$((n+1)); else printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$e" "$b" "$k" >> "$tmp"; fi; done < "$DB"
    mv "$tmp" "$DB"; echo "removed $n stale claim(s)";;
  status) t=$(now); c=0; while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue; c=$((c+1))
      s=live; [ "$e" -le "$t" ] && s=STALE; printf '%-5s %-40s %-14s until %s  %s  %s\n' "$s" "$p" "$o" "$(fmt "$e")" "$b" "$k"; done < "$DB"
    [ $c -gt 0 ] || echo "no claims";;
  check) [ ${#paths[@]} -gt 0 ] || die "no paths"; t=$(now); rc=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue; for w in "${paths[@]}"; do
      overlap "$w" "$p" && { s=live; [ "$e" -le "$t" ] && s=STALE; [ $s = live ] && rc=1; echo "claim ($s): $p by $o"; }; done; done < "$DB"
    ov=""; [ $nogh = 1 ] || ov=$(pr_overlaps "${paths[@]}" || true); [ -z "$ov" ] || { rc=3; echo "$ov" | sed 's/^/open PR: /'; }
    [ $rc = 0 ] && echo "clear"; exit $rc;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2;;
esac
