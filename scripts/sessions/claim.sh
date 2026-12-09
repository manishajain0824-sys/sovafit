#!/usr/bin/env bash
# Claim files/areas so parallel Claude sessions don't collide. Built on lock.sh (atomic mkdir).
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
ttl_s() { case "$1" in *m) echo $(( ${1%m} * 60 ));; *h) echo $(( ${1%h} * 3600 ));; *d) echo $(( ${1%d} * 86400 ));;
  *[!0-9]*|"") die "bad ttl: $1 (e.g. 90m, 4h, 1d)";; *) echo "$1";; esac; }
overlap() { [ "$1" = "$2" ] || case "$1/" in "$2"/*) return 0;; esac; case "$2/" in "$1"/*) return 0;; esac; return 1; }
lock() { local i=0; until "$LOCK" acquire claims "claim.sh $$" >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 100 ] && die "claims lock busy (if stuck: lock.sh release claims)"; sleep 0.1; done; trap '"$LOCK" release claims >/dev/null' EXIT; }
fmt() { date -r "$1" '+%F %H:%M' 2>/dev/null || date -d "@$1" '+%F %H:%M'; }

cmd="${1:-}"; [ $# -gt 0 ] && shift
paths=(); owner=""; ttl=4h; branch="-"; task="-"; allowpr=0; nogh=0; force=0; all=0
while [ $# -gt 0 ]; do case "$1" in
  --owner) owner="${2:?}"; shift 2;; --ttl) ttl="${2:?}"; shift 2;; --branch) branch="${2:?}"; shift 2;;
  --task) task="${2:?}"; shift 2;; --allow-pr-overlap) allowpr=1; shift;; --no-gh) nogh=1; shift;;
  --force) force=1; shift;; --all) all=1; shift;; -*) die "unknown flag $1";; *) paths+=("$(norm "$1")"); shift;; esac; done
clean() { printf '%s' "$1" | tr '\t\n' '  '; }
need_owner() { [ -n "$owner" ] || die "--owner required"; owner=$(clean "$owner"); task=$(clean "$task"); }

# stdout: "PR#<n> <path-it-touches>" lines for open PRs touching any of $@ (read-only gh)
pr_overlaps() {
  command -v gh >/dev/null 2>&1 || { echo "warn: gh missing, PR overlap not checked" >&2; return 0; }
  local json; json=$(gh pr list --state open --limit 100 --json number,files 2>/dev/null) || { echo "warn: gh failed, PR overlap not checked" >&2; return 0; }
  local want f n; while IFS=$'\t' read -r n f; do for want in "$@"; do overlap "$want" "$f" && echo "PR#$n $f"; done; done \
    < <(printf '%s' "$json" | jq -r '.[] | .number as $n | .files[]? | [$n, .path] | @tsv')
}

case "$cmd" in
  claim) [ ${#paths[@]} -gt 0 ] || die "no paths"; need_owner; secs=$(ttl_s "$ttl")
    lock; t=$(now); tmp=$(mktemp); stale=""; conflicts=""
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
    for w in "${paths[@]}"; do grep -v "^$w	$owner	" "$tmp" > "$tmp.2" || true; mv "$tmp.2" "$tmp"
      printf '%s\t%s\t%s\t%s\t%s\n' "$w" "$owner" "$exp" "$branch" "$task" >> "$tmp"; done
    mv "$tmp" "$DB"; [ -z "$stale" ] || printf '%s' "$stale"
    printf -- '- [ ] %s — %s — %s — %s [claim:%s]\n' "$task" "$owner" "$branch" "${paths[*]}" "$owner" >> "$TASKS"
    echo "claimed ${paths[*]} for $owner until $(fmt "$exp")";;
  renew) [ ${#paths[@]} -gt 0 ] || die "no paths"; need_owner; secs=$(ttl_s "$ttl"); lock; exp=$(( $(now) + secs )); tmp=$(mktemp); n=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue
      for w in "${paths[@]}"; do [ "$w" = "$p" ] && [ "$o" = "$owner" ] && { e=$exp; n=$((n+1)); }; done
      printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$e" "$b" "$k" >> "$tmp"; done < "$DB"
    mv "$tmp" "$DB"; [ $n -gt 0 ] || { echo "nothing to renew for $owner"; exit 1; }; echo "renewed $n claim(s) until $(fmt "$exp")";;
  release) need_owner; [ $all = 1 ] || [ ${#paths[@]} -gt 0 ] || die "paths or --all"; lock; tmp=$(mktemp); n=0
    while IFS=$'\t' read -r p o e b k; do [ -n "$p" ] || continue; drop=0
      if [ $all = 1 ]; then [ "$o" = "$owner" ] && drop=1; else for w in "${paths[@]}"; do [ "$w" = "$p" ] && { [ "$o" = "$owner" ] || [ $force = 1 ]; } && drop=1; done; fi
      if [ $drop = 1 ]; then n=$((n+1)); else printf '%s\t%s\t%s\t%s\t%s\n' "$p" "$o" "$e" "$b" "$k" >> "$tmp"; fi; done < "$DB"
    mv "$tmp" "$DB"
    if ! grep -q "^$owner	" "$DB" && [ -f "$TASKS" ]; then grep -vF "[claim:$owner]" "$TASKS" > "$TASKS.new" || true; mv "$TASKS.new" "$TASKS"; fi
    [ $n -gt 0 ] || { echo "nothing released (not yours? use --force)"; exit 1; }; echo "released $n claim(s)";;
  gc) lock; t=$(now); tmp=$(mktemp); n=0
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
