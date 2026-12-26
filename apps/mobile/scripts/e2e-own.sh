#!/usr/bin/env bash
# Sourced by mobile-e2e.sh. Two simulator runs on one Mac must share nothing, so each run has its own simulator, local
# Supabase stack, Metro port and helper ports (the ports are env: see mobile-e2e.sh). The two rules that need more
# than a number live here, so they can be tested without a simulator (scripts/e2e-own.test.ts).

# The lock the flows hold while they run: they reset the stack's seed client, so one run per stack. The default stack
# (API on 54321) keeps the lock every other tool on this Mac already uses for it; any other stack has its own.
e2e_db_lock() { # <the stack's API port>
  if [ "$1" = 54321 ]; then echo /tmp/sovafit-localdb.lock; else echo "/tmp/sovafit-localdb-$1.lock"; fi
}

_e2e_claim_file() { echo "${E2E_CLAIM_DIR:-/tmp}/sovafit-sim-$1.claim"; }

# One run per simulator. Fails (1) when another run that is still going has this simulator. A claim left behind by a
# run that was killed counts for nothing. Safe to call twice.
e2e_claim_sim() { # <simulator id>
  local f other _
  f="$(_e2e_claim_file "$1")"
  for _ in 1 2; do
    # noclobber: of two runs that start together only one can create the file.
    if (set -o noclobber; echo "$$" > "$f") 2>/dev/null; then return 0; fi
    other="$(cat "$f" 2>/dev/null || true)"
    if [ "$other" = "$$" ]; then return 0; fi
    if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then return 1; fi
    rm -f "$f"
  done
  return 1
}

# Gives the simulator back. Never removes another run's claim.
e2e_release_sim() { # <simulator id>
  local f
  f="$(_e2e_claim_file "$1")"
  if [ "$(cat "$f" 2>/dev/null || true)" = "$$" ]; then rm -f "$f"; fi
  return 0
}
