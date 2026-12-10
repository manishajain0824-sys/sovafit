#!/bin/bash -p
# PRODUCTION autotrigger entry (SIGNER domain, user sovasign), started by a LaunchDaemon every ~2 min. Installed root:wheel 755 in
# /usr/local/libexec/sovafit-review/ and listed in MANIFEST.sha256 (same integrity self-check as review-pr). Takes NO arguments.
# It only lists PRs (read) and runs the unchanged review-pr wrapper; it never merges, approves, edits settings or touches the key.
set -euo pipefail
PATH=/usr/bin:/bin:/usr/sbin:/sbin
for v in $(compgen -e); do unset "$v" 2>/dev/null || true; done
PATH=/usr/bin:/bin:/usr/sbin:/sbin; export PATH LC_ALL=C
HOME=/Users/sovasign; export HOME
INSTALL_DIR=/usr/local/libexec/sovafit-review
PLIST=/Library/LaunchDaemons/app.caltracker.review-autotrigger.plist
CTL_DIR=/private/var/sovafit-review/ctl          # sovasign-owned 755: only sudo can create/delete PAUSE in it
[ "$#" -eq 0 ] || { echo "usage: autotrigger.sh (no arguments)" >&2; exit 64; }

# BEGIN integrity (identical copy lives in reviewer-run; a test diffs them)
integrity_fail() { echo "review-bot: integrity check failed: $1" >&2; exit 70; }
# chain_ok <path> <uid> <top>: path and every parent up to <top> owned by uid, no symlinks, not group/other writable
chain_ok() {
  local d=$1 uid=$2 top=$3 st
  while :; do
    [ ! -L "$d" ] || integrity_fail "symlink in path: $d"
    st=$(stat -f '%u %Lp' "$d") || integrity_fail "stat $d"
    [ "${st% *}" = "$uid" ] || integrity_fail "$d not owned by expected owner"
    [ $(( 8#${st#* } & 8#022 )) -eq 0 ] || integrity_fail "$d writable by group/other"
    [ "$d" = "$top" ] && break
    d=$(dirname "$d")
  done
}
# exe_ok <path> <uid> <top>: resolve symlinks, then the real file and all its parents must pass chain_ok, and so must the
# directory that holds the link itself (else the link could be swapped after the check). Sets EXE_RESOLVED: the caller must
# run THAT path, never the link.
EXE_RESOLVED=""
exe_ok() {
  local p
  p=$(readlink -f "$1" 2>/dev/null) || integrity_fail "cannot resolve $1"
  [ -f "$p" ] && [ -x "$p" ] || integrity_fail "$1 is not an executable file"
  chain_ok "$p" "$2" "$3"
  chain_ok "$(dirname "$1")" "$2" "$3"
  EXE_RESOLVED=$p
}
integrity_check() { # $1 dir $2 expected owner uid $3 top of the parent walk (prod: /)
  local dir=$1 uid=$2 top=$3 f st
  [ -d "$dir" ] && [ ! -L "$dir" ] || integrity_fail "install dir missing or symlink"
  chain_ok "$dir" "$uid" "$top"
  [ -f "$dir/MANIFEST.sha256" ] || integrity_fail "manifest missing"
  for f in "$dir"/* "$dir"/.[!.]*; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    [ -f "$f" ] && [ ! -L "$f" ] || integrity_fail "unexpected non-file $f"
    chain_ok "$f" "$uid" "$dir"
    [ "$f" = "$dir/MANIFEST.sha256" ] || grep -q -- "  $(basename "$f")\$" "$dir/MANIFEST.sha256" || integrity_fail "unlisted file $(basename "$f")"
  done
  ( cd "$dir" && /usr/bin/shasum -a 256 -c MANIFEST.sha256 >/dev/null 2>&1 ) || integrity_fail "sha256 mismatch"
}
# END integrity
integrity_check "$INSTALL_DIR" 0 /
# shellcheck source=/dev/null
. "$INSTALL_DIR/autotrigger-lib.sh"
SIGNER_UID=$(/usr/bin/id -u sovasign 2>/dev/null) || integrity_fail "no user sovasign"
at_perm_checks "${BASH_SOURCE[0]}" "$INSTALL_DIR" "$PLIST" "$CTL_DIR" "$SIGNER_UID" 0 /

# shellcheck source=/dev/null
. "$INSTALL_DIR/lib.sh"
# shellcheck source=/dev/null
. "$INSTALL_DIR/config.prod.sh"
AT_DIR=/Users/sovasign/.sovafit/autotrigger
PAUSE_FILE="$CTL_DIR/PAUSE"
AT_WRAPPER="$INSTALL_DIR/review-pr"
AT_DAILY_MAX=20; AT_DAILY_FILE=/private/var/sovafit-review/MAX_PER_DAY; AT_ROOT_UID=0   # file optional, must be root-owned
AT_JITTER_MAX=45; AT_BACKOFF_BASE=300; AT_MAX_TRIES=3
autotrigger_main
