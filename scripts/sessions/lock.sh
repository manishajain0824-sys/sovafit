#!/usr/bin/env bash
# Resource lock via atomic hard link (ln). NOT mkdir: on the GitHub Linux runner mkdir let 2 of 6 racers both "win" (6/100 rounds measured), losing claim rows. Usage: lock.sh acquire|release|status <name> [owner-note]
# Names: [A-Za-z0-9._-]+ (e.g. migrations, release, deploy, claims). Stale after 4h (printed, never auto-broken).
# Lock file: $SOVAFIT_OPS_DIR/locks/<name>.lock (owner note inside) (default ~/sovafit-ops/locks).
set -eu
OPS="${SOVAFIT_OPS_DIR:-$HOME/sovafit-ops}"; D="$OPS/locks"; mkdir -p "$D"
cmd="${1:-}"; n="${2:-}"; note="${3:-$$}"
[ -n "$n" ] || { echo "usage: $0 acquire|release|status <name> [note]" >&2; exit 2; }
case "$n" in *[!A-Za-z0-9._-]*|.|..|.*) echo "invalid lock name: $n" >&2; exit 2;; esac
L="$D/$n.lock"
age() { # seconds since lock file mtime
  local m; m=$(stat -c %Y "$L" 2>/dev/null || true)  # GNU first: GNU `stat -f` means filesystem status and prints garbage
  case "$m" in ""|*[!0-9]*) m=$(stat -f %m "$L" 2>/dev/null || true);; esac  # BSD/macOS
  case "$m" in ""|*[!0-9]*) m=0;; esac; echo $(( $(date +%s) - m )); }
case "$cmd" in
  acquire) t="$D/.$n.$$.$RANDOM.tmp"; echo "$note @ $(date -u +%FT%TZ)" > "$t"   # owner text is complete before the lock appears
           if [ ! -d "$L" ] && ln "$t" "$L" 2>/dev/null; then rm -f "$t"; echo "acquired $n"
           else rm -f "$t"; s=""; [ "$(age)" -gt 14400 ] && s=" (STALE >4h: verify, then release manually)"
                echo "HELD $n by: $(cat "$L" 2>/dev/null)$s"; exit 1; fi ;;
  release) rm -rf "$L"; echo "released $n" ;;
  status)  if [ -e "$L" ]; then s=""; [ "$(age)" -gt 14400 ] && s=" (STALE >4h)"; echo "HELD by: $(cat "$L" 2>/dev/null)$s"; else echo free; fi ;;
  *) echo "usage: $0 acquire|release|status <name> [note]" >&2; exit 2 ;;
esac
