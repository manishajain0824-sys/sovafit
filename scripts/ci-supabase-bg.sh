#!/usr/bin/env bash
# CI only: run `supabase start` (mostly Docker image pulls) while the job installs packages and browsers.
# Usage: ci-supabase-bg.sh start   (returns at once)
#        ci-supabase-bg.sh wait    (before anything that needs the stack; prints the log, fails if the start failed)
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${RUNNER_TEMP:?CI only}"
log="$dir/supabase-start.log"
status="$dir/supabase-start.status"

case "${1:-}" in
  start)
    rm -f "$status"
    nohup bash -c 'supabase start -x studio,imgproxy,vector,logflare,supavisor && bash scripts/reload-auth-templates.sh
      echo $? > "$1.tmp" && mv "$1.tmp" "$1"' _ "$status" > "$log" 2>&1 < /dev/null &
    ;;
  wait)
    for _ in $(seq 600); do
      [ -f "$status" ] && break
      sleep 1
    done
    cat "$log"
    [ -f "$status" ] || { echo "::error::supabase start did not finish within 10 minutes" >&2; exit 1; }
    exit "$(cat "$status")"
    ;;
  *)
    echo "usage: $0 start|wait" >&2
    exit 2
    ;;
esac
