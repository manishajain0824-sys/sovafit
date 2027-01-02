#!/usr/bin/env bash
# Prints API_URL, ANON_KEY and PUBLISHABLE_KEY of the LOCAL Supabase stack as eval-able lines; exit 3 if it isn't up.
# `supabase status` exits non-zero while optional services (studio, imgproxy, …) are stopped, and under pipefail
# `supabase status | grep` then read as "not running" or killed the caller. So read the output once, ignoring the
# exit code, and look for the API URL. Never prints the service role key or the DB URL.
# Usage: eval "$(apps/mobile/scripts/local-supabase-env.sh)"   (SUPABASE_BIN overrides the CLI, for tests)
set -euo pipefail
status=$("${SUPABASE_BIN:-supabase}" status -o env 2>/dev/null || true)
lines=$(printf '%s\n' "$status" | grep -E '^(API_URL|ANON_KEY|PUBLISHABLE_KEY)=' || true)
# No `| grep -q` here: it stops reading at the first match, the writer then dies of SIGPIPE when more lines are still to
# come, and pipefail reads a running stack as down (a few times in a thousand on a busy machine).
case $'\n'"$lines" in *$'\n'API_URL=*) ;; *) exit 3 ;; esac
printf '%s\n' "$lines"
