#!/usr/bin/env bash
# CI only: run the Edge Functions server for the e2e tests and start it again when it crashes ("Bus error (core dumped)",
# exit 135: 8 jobs from 17 to 24 Dec 2026, cause unknown), at most 3 times. Without this every later test that needs a
# function fails. Each restart leaves a warning in the log and on the run's summary page, so the crashes stay countable.
# A server that never starts still fails the job: the last crash's exit code is this script's.
# Usage: ci-functions-serve.sh <command that serves the functions> [args]
set -uo pipefail
max=3
restarts=0
child=
# Stopped from outside: stop the server too, and don't start it again.
trap '[ -n "$child" ] && kill "$child" 2>/dev/null; exit 143' TERM INT

while true; do
  "$@" &
  child=$!
  wait "$child"
  code=$?
  if [ "$restarts" -ge "$max" ]; then
    echo "::error::The Edge Functions server stopped again (exit $code) after $max restarts; giving up." >&2
    [ "$code" -ne 0 ] || code=1
    exit "$code"
  fi
  restarts=$((restarts + 1))
  line="The Edge Functions server stopped (exit $code) at $(date -u +%H:%M:%S) UTC; restart $restarts of $max."
  echo "::warning::$line" >&2
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "- :warning: $line" >> "$GITHUB_STEP_SUMMARY"
  sleep "${RESTART_PAUSE:-2}"
done
