#!/usr/bin/env bash
# Resource lock via atomic mkdir. Usage: lock.sh acquire|release|status <name> [owner-note]
# Names: [A-Za-z0-9._-]+ (e.g. migrations, release, deploy, claims). Stale after 4h (printed, never auto-broken).
# Dir: $SOVAFIT_OPS_DIR/locks (default ~/sovafit-ops/locks).
set -eu
OPS="${SOVAFIT_OPS_DIR:-$HOME/sovafit-ops}"; D="$OPS/locks"; mkdir -p "$D"
cmd="${1:-}"; n="${2:-}"; note="${3:-$$}"
[ -n "$n" ] || { echo "usage: $0 acquire|release|status <name> [note]" >&2; exit 2; }
case "$n" in *[!A-Za-z0-9._-]*|.|..|.*) echo "invalid lock name: $n" >&2; exit 2;; esac
L="$D/$n.lock"
age() { # seconds since owner file mtime
  local m; m=$(stat -c %Y "$L/owner" 2>/dev/null || true)  # GNU first: GNU `stat -f` means filesystem status and prints garbage
  case "$m" in ""|*[!0-9]*) m=$(stat -f %m "$L/owner" 2>/dev/null || true);; esac  # BSD/macOS
  case "$m" in ""|*[!0-9]*) m=0;; esac; echo $(( $(date +%s) - m )); }
case "$cmd" in
  acquire) if mkdir "$L" 2>/dev/null; then echo "$note @ $(date -u +%FT%TZ)" > "$L/owner"; echo "$(date +%s.%N) ACQ $n ino=$(stat -c %i "$L" 2>/dev/null) pid=$$ ppid=$PPID note=$note" >> "$OPS/lock.log"; echo "acquired $n"
           else s=""; [ "$(age)" -gt 14400 ] && s=" (STALE >4h: verify, then release manually)"
                echo "HELD $n by: $(cat "$L/owner" 2>/dev/null)$s"; exit 1; fi ;;
  release) echo "$(date +%s.%N) REL $n ino=$(stat -c %i "$L" 2>/dev/null) pid=$$ ppid=$PPID" >> "$OPS/lock.log"; rm -rf "$L"; echo "$(date +%s.%N) REL-DONE $n pid=$$" >> "$OPS/lock.log"; echo "released $n" ;;
  status)  if [ -d "$L" ]; then s=""; [ "$(age)" -gt 14400 ] && s=" (STALE >4h)"; echo "HELD by: $(cat "$L/owner" 2>/dev/null)$s"; else echo free; fi ;;
  *) echo "usage: $0 acquire|release|status <name> [note]" >&2; exit 2 ;;
esac
