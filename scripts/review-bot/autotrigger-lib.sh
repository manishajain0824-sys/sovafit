# shellcheck shell=bash
# Review-bot autotrigger library (bash 3.2). Sourced by autotrigger.sh (prod) and autotrigger-test (tests) AFTER lib.sh and a config.
# One run = one poll: list open PRs into main (read only), pick at most ONE that is ready, run the unchanged `review-pr <n>` wrapper.
# It never posts, approves, merges or edits anything itself; the wrapper is the only thing that can post a Review-Record.
# Needs: lib.sh functions, and AT_DIR PAUSE_FILE AT_WRAPPER AT_JITTER_MAX AT_BACKOFF_BASE AT_MAX_TRIES (and the lib.sh config).
# State (all under AT_DIR, mode 700): attempts/<sha> = tries for that head, backoff = "<until-epoch> <consecutive>", lock/.

# Fail-closed permission checks (exit 70 via integrity_fail/chain_ok from the entry's integrity block): the running script, the install dir,
# the LaunchDaemon plist and the kill-switch dir must not be writable by anyone but root (or, for the kill-switch dir, sovasign).
at_perm_checks() { # $1 self $2 install dir $3 plist $4 ctl dir $5 signer uid $6 root uid $7 top of the walk
  local self=$1 inst=$2 plist=$3 ctl=$4 suid=$5 ruid=$6 top=$7 p
  p=$(readlink -f "$self" 2>/dev/null) || integrity_fail "cannot resolve own path"
  [ "$p" = "$inst/autotrigger.sh" ] || integrity_fail "not running from the install dir"
  chain_ok "$p" "$ruid" "$top"
  [ -f "$plist" ] || integrity_fail "launchd plist missing"
  chain_ok "$plist" "$ruid" "$top"
  chain_ok "$(dirname "$ctl")" "$ruid" "$top"
  chain_ok "$ctl" "$suid" "$ctl"     # owner sovasign, not group/other writable, not a symlink
}
at_num() { case "$1" in ''|*[!0-9]*) return 1;; esac; }
at_get() { # $1 file -> RS (0 if absent / not a number)
  read_state "$1"; at_num "${RS:-}" || RS=0
}
at_backoff_set() { # exponential: base * 2^(consecutive-1), capped at 30 min
  local until=0 n=0 secs now; now=$(date +%s)
  read_state "$AT_DIR/backoff"; [ -z "$RS" ] || { n=${RS#* }; at_num "$n" || n=0; }
  n=$((n+1)); [ "$n" -le 10 ] || n=10
  secs=$((AT_BACKOFF_BASE << (n-1))); [ "$secs" -le 1800 ] || secs=1800
  write_atomic "$AT_DIR/backoff" "$((now+secs)) $n"
  log_event "autotrigger-backoff" "secs=$secs consecutive=$n"
}
at_backoff_clear() { rm -f "$AT_DIR/backoff"; }
at_backoff_active() { # returns 0 while backing off
  local until; read_state "$AT_DIR/backoff"; [ -n "$RS" ] || return 1
  until=${RS%% *}; at_num "$until" || return 1
  [ "$(date +%s)" -lt "$until" ]
}
# 0 = a bot Review-Record for this sha is on the PR | 1 = none | 2 = could not read (fail closed: do nothing)
at_has_record() { # $1 pr $2 sha
  local page=1 c n
  while [ "$page" -le 50 ]; do
    c=$(api GET "/repos/$REPO/issues/$1/comments?per_page=100&page=$page") || return 2
    printf '%s' "$c" | jq -e --arg id "$BOT_ID" --arg sha "$2" \
      'any(.[]; (.user.id|tostring)==$id and .user.type=="Bot" and ((.body|split("\n")[0]|startswith("Review-Record: sha=" + $sha + " "))))' >/dev/null && return 0
    n=$(printf '%s' "$c" | jq 'length') || return 2
    [ "$n" -ge 100 ] || return 1
    page=$((page+1))
  done
  return 2
}
# 0 = the NEWEST `check` run of this exact sha, created by the GitHub Actions app, completed with success | 1 = not green | 2 = unreadable
# (a failed rerun after an earlier success is not green; a same-named check from any other app is ignored)
at_check_green() { # $1 sha
  local c
  c=$(api GET "/repos/$REPO/commits/$1/check-runs?check_name=check&filter=all&per_page=100") || return 2
  printf '%s' "$c" | jq -e '[.check_runs[]? | select(.name=="check" and .app.slug=="github-actions")] | sort_by(.id) | last
    | (. != null) and .status=="completed" and .conclusion=="success"' >/dev/null
}
# Audit lines for the repeating states (idle, paused, unreadable, capped, backoff, busy) are logged on a state change or at most hourly.
at_log_state() { # $1 key $2 detail
  local now k t; now=$(date +%s); read_state "$AT_DIR/laststate"
  k=${RS%% *}; t=${RS#* }; at_num "$t" || t=0
  if [ "$k" != "$1" ] || [ $((now-t)) -ge 3600 ]; then log_event "autotrigger-$1" "${2:-}"; write_atomic "$AT_DIR/laststate" "$1 $now"; fi
}
# Daily cap on reviews STARTED by the poller across all PRs. The limit comes from the root-installed script, or from a root-owned file.
at_daily_limit() { # $1 file $2 default $3 root uid -> prints the limit
  local f=$1 v st
  if [ -e "$f" ] || [ -L "$f" ]; then
    [ -f "$f" ] && [ ! -L "$f" ] || { echo 0; return; }
    st=$(stat -f '%u %Lp' "$f") || { echo 0; return; }
    [ "${st% *}" = "$3" ] && [ $(( 8#${st#* } & 8#022 )) -eq 0 ] || { echo 0; return; }   # not root-owned / writable by others: refuse everything (cap 0)
    v=$(head -c 8 "$f" | tr -d ' \n'); at_num "$v" && [ "$v" -le 1000 ] && { echo "$v"; return; }
    echo 0; return
  fi
  echo "$2"
}

autotrigger_main() {
  PR=-; SHA=-; TOKEN=""
  trap 'release_all; revoke_token' EXIT
  [ -n "${HOME:-}" ] && [ "${HOME#/}" != "$HOME" ] || die 17 "HOME not set by the entry"
  export TMPDIR="$HOME/tmp"; secure_dir "$TMPDIR"
  # kill switch first: nothing else happens (no token, no network) while the file exists
  secure_dir "$AT_DIR"; secure_dir "$AT_DIR/attempts"
  if [ -e "$PAUSE_FILE" ] || [ -L "$PAUSE_FILE" ]; then at_log_state paused; exit 0; fi
  try_lock "$AT_DIR/lock" || { at_log_state busy; exit 0; }
  if at_backoff_active; then at_log_state backoff-wait; exit 0; fi
  local today day cnt limit; today=$(date -u +%F)
  read_state "$AT_DIR/daily"; day=${RS%% *}; cnt=${RS#* }; at_num "$cnt" && [ "$day" = "$today" ] || cnt=0
  limit=$(at_daily_limit "$AT_DAILY_FILE" "$AT_DAILY_MAX" "$AT_ROOT_UID")
  if [ "$cnt" -ge "$limit" ]; then at_log_state daily-cap "limit=$limit"; exit 0; fi
  [ -f "$KEY_FILE" ] && [ ! -L "$KEY_FILE" ] && [ -r "$KEY_FILE" ] || die 17 "signing key missing, a symlink or unreadable"
  mint_token
  local list
  list=$(api GET "/repos/$REPO/pulls?state=open&base=main&per_page=100") || { log_event "autotrigger-list-failed" "http=${API_CODE:-?}"; at_backoff_set; exit 0; }
  # open, not draft, base main, head in THIS repository (the wrapper refuses forks too); lowest PR number first
  local rows; rows=$(printf '%s' "$list" | jq -r --arg r "$REPO" \
    '[.[] | select(.state=="open" and (.draft|not) and .base.ref=="main" and .head.repo.full_name==$r)] | sort_by(.number) | .[] | "\(.number) \(.head.sha)"') \
    || { log_event "autotrigger-list-bad"; exit 0; }
  local pick="" num sha n rc gate=0
  while read -r num sha; do
    [ -n "$num" ] || continue
    at_num "$num" && printf '%s' "$sha" | grep -Eq '^[0-9a-f]{40}$' || continue
    PR=$num; SHA=$sha
    at_get "$AT_DIR/attempts/$sha"; [ "$RS" -lt "$AT_MAX_TRIES" ] || continue
    rc=0; at_has_record "$num" "$sha" || rc=$?
    [ "$rc" -eq 1 ] || { [ "$rc" -eq 0 ] || at_log_state skip-comments; continue; }
    rc=0; at_check_green "$sha" || rc=$?
    if [ "$rc" -eq 2 ]; then gate=2; at_log_state check-unreadable "http=${API_CODE:-?}"; continue; fi
    [ "$rc" -eq 0 ] || continue
    pick="$num $sha"; break
  done <<<"$rows"
  PR=-; SHA=-
  [ -n "$pick" ] || { [ "$gate" -eq 2 ] || at_log_state idle; exit 0; }
  num=${pick% *}; sha=${pick#* }; PR=$num; SHA=$sha
  # hand the token back before the long run: the wrapper mints its own
  revoke_token
  [ "$AT_JITTER_MAX" -le 0 ] || sleep $((RANDOM % (AT_JITTER_MAX + 1)))
  # the kill switch also wins over a jitter sleep
  if [ -e "$PAUSE_FILE" ] || [ -L "$PAUSE_FILE" ]; then log_event "autotrigger-paused"; exit 0; fi
  at_get "$AT_DIR/attempts/$sha"; n=$RS
  write_atomic "$AT_DIR/attempts/$sha" "$((n+1))"      # counted before the run: a crash cannot cause an endless loop
  write_atomic "$AT_DIR/daily" "$today $((cnt+1))"
  write_atomic "$AT_DIR/laststate" "run 0"
  log_event "autotrigger-run" "try=$((n+1)) today=$((cnt+1))/$limit"
  rc=0; "$AT_WRAPPER" "$num" >/dev/null 2>&1 || rc=$?
  log_event "autotrigger-result" "rc=$rc"
  case "$rc" in
    0)  at_backoff_clear;;
    75) write_atomic "$AT_DIR/attempts/$sha" "$n"; at_backoff_set;;     # busy: not the PR's fault, do not burn a try
    17) at_backoff_set;;                                                # API/state trouble: wait longer each time
    14) at_backoff_clear;;                                              # bad reviewer output: counts as a try, wrapper caps at 3
    10|11|12|13|15|16) write_atomic "$AT_DIR/attempts/$sha" "$AT_MAX_TRIES";;   # final for this sha: never retried
    70) write_atomic "$AT_DIR/attempts/$sha" "$AT_MAX_TRIES"; at_backoff_set;;  # integrity / not configured
    *)  write_atomic "$AT_DIR/attempts/$sha" "$AT_MAX_TRIES";;          # usage or unknown: never loop
  esac
  exit 0
}
