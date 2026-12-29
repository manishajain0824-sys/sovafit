#!/usr/bin/env bash
# Sourced by mobile-e2e.sh and run-e2e.sh. Two simulator runs on one Mac must share nothing, so each run has its own
# simulator, local Supabase stack, Metro port and helper ports (the ports are env: see mobile-e2e.sh). The rules that
# need more than a number live here, once, for both runners, so they can be tested without a simulator
# (scripts/e2e-own.test.ts).

# The lock the flows hold while they run: they reset the stack's seed client, so one run per stack. The default stack
# (API on 54321, also when the port is not known) keeps the lock every other tool on this Mac already uses for it; any
# other stack has its own.
e2e_db_lock() { # <the stack's API port>
  if [ -z "${1:-}" ] || [ "$1" = 54321 ]; then echo /tmp/sovafit-localdb.lock; else echo "/tmp/sovafit-localdb-$1.lock"; fi
}

# The file that says which run has a simulator (it holds that run's process id).
e2e_claim_file() { echo "${E2E_CLAIM_DIR:-/tmp}/sovafit-sim-$1.claim"; }

# Runs a command while holding a lock file, waiting up to 20 s for it (lockf on a Mac, flock on Linux).
_e2e_locked() { # <lock file> <command...>
  local lock=$1; shift
  if command -v lockf >/dev/null 2>&1; then lockf -k -t 20 "$lock" "$@"
  elif command -v flock >/dev/null 2>&1; then flock -w 20 "$lock" "$@"
  else echo "e2e-own: neither lockf nor flock is here" >&2; return 1; fi
}

# One run per simulator. Fails (1) when another run that is still going has this simulator. A claim left behind by a
# run that was killed counts for nothing. Safe to call twice. Looking and claiming happen under one lock, so of two
# runs that start together exactly one gets the simulator.
e2e_claim_sim() { # <simulator id>
  local f
  f="$(e2e_claim_file "$1")"
  # shellcheck disable=SC2016  # the inner script's variables are its own
  _e2e_locked "$f.lock" bash -c '
    other="$(cat "$1" 2>/dev/null || true)"
    if [ -n "$other" ] && [ "$other" != "$2" ] && kill -0 "$other" 2>/dev/null; then exit 1; fi
    echo "$2" > "$1"' _ "$f" "$$"
}

# Gives the simulator back. Never removes another run's claim.
e2e_release_sim() { # <simulator id>
  local f
  f="$(e2e_claim_file "$1")"
  if [ "$(cat "$f" 2>/dev/null || true)" = "$$" ]; then rm -f "$f"; fi
  return 0
}

# The ids of the booted simulators, one a line.
e2e_booted_udids() {
  xcrun simctl list devices booted 2>/dev/null | sed -nE 's/.*\(([0-9A-Fa-f-]{36})\) \(Booted\).*/\1/p'
}

# True when something already listens on this port.
e2e_port_busy() { # <port>
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

# Starts this run's helper bridge in the background, from apps/mobile. It works on this run's stack and simulator
# only: the stack's address is handed over (an inherited SUPABASE_URL would win otherwise), inherited keys are dropped
# so they come from that stack's own status, and a push goes to this simulator, not to "whichever is booted". With a
# relay port the helper also runs the offline relay. Sets E2E_HELPER_PID (to stop it) and E2E_HELPER_RUN, the name the
# helper answers with on /whoami.
e2e_start_helper() { # <port> <the stack's API address> <simulator id> [relay port]
  E2E_HELPER_RUN="$$.$RANDOM$RANDOM"
  local own=(SUPABASE_URL="$2" E2E_SIM_UDID="$3" E2E_HELPER_RUN="$E2E_HELPER_RUN")
  if [ -n "${4:-}" ]; then own+=(E2E_PROXY_PORT="$4"); fi
  env -u SUPABASE_SERVICE_ROLE_KEY -u SUPABASE_ANON_KEY -u MAILPIT_URL -u E2E_PROXY_PORT "${own[@]}" \
    pnpm exec tsx scripts/e2e-helper.ts serve "$1" &
  E2E_HELPER_PID=$!
}

# Waits until this run's OWN helper answers on its port. "Something is healthy on the port" is not enough: when the
# port was taken (or is taken between the look and the start), the answer comes from another run's helper, and the
# flows would then reset that run's database. So the helper must still be running and must answer with this run's
# name. Fails (1) with the reason otherwise.
e2e_wait_helper() { # <port> <seconds>
  for _ in $(seq 1 "$(( $2 * 5 ))"); do
    if ! kill -0 "${E2E_HELPER_PID:-0}" 2>/dev/null; then
      echo "e2e-own: this run's helper ended before it answered on port $1 (is the port taken?)." >&2
      return 1
    fi
    if [ -n "${E2E_HELPER_RUN:-}" ] && [ "$(curl -fs --max-time 2 "http://127.0.0.1:$1/whoami" 2>/dev/null || true)" = "$E2E_HELPER_RUN" ]; then
      return 0
    fi
    sleep 0.2
  done
  echo "e2e-own: no answer from this run's own helper on port $1 in $2 s (another run's helper may have the port)." >&2
  return 1
}

# The app a run installs. The Debug app looks for Metro in this order: a saved setting (RCT_jsLocation, which every
# launchApp with clearState wipes), then ip.txt inside the app, then localhost:8081; and it only ever takes an address
# where a Metro answers. So a run on another port cannot rely on the setting: after the first clearState its app would
# load the JS of whoever is on 8081, another run's, pointed at that run's database. Such a run installs its own copy
# of the app with ip.txt = 127.0.0.1:<port>: that copy asks its own Metro or nobody. A run on 8081 installs the app as
# it is. Prints the path to install. The copy is signed again (ad hoc, like the build): a changed bundle no longer
# matches its seal, and an app that fails that check loses its keychain, which sign-in needs. Entitlements are kept:
# those in the signature by codesign, those in the binary itself (a simulator build) are not touched.
e2e_app_for_port() { # <Sovafit.app> <Metro port> <folder for the copy>
  local app=$1 port=$2 dir=$3 copy
  if [ "$port" = 8081 ]; then echo "$app"; return 0; fi
  # The real folder: copying a link would copy the link, and ip.txt and the new signature would land in the built app.
  app="$(cd "$app" 2>/dev/null && pwd -P)" || { echo "e2e-own: no app at $1" >&2; return 1; }
  copy="$dir/$(basename "$app")"
  rm -rf "$copy"
  mkdir -p "$dir" || return 1
  # -c: a copy-on-write clone where the disk can do it (no extra space), else a plain copy.
  cp -cR "$app" "$copy" 2>/dev/null || { rm -rf "$copy"; cp -R "$app" "$copy"; } || return 1
  printf '127.0.0.1:%s\n' "$port" > "$copy/ip.txt" || return 1
  codesign --force --sign - --preserve-metadata=entitlements "$copy" >/dev/null 2>&1 || { echo "e2e-own: could not sign the app copy $copy" >&2; return 1; }
  echo "$copy"
}
