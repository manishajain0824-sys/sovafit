#!/usr/bin/env bash
# Call before heavy work (e2e runs, iOS builds, parallel agents): exits 1 when the Mac is short on disk or busy.
#   scripts/heavy-guard.sh && pnpm test:e2e
# Limits: free disk >= HEAVY_GUARD_MIN_GB (default 8) and 1-minute load average <= 2 x CPU cores.
set -euo pipefail

min_gb=${HEAVY_GUARD_MIN_GB:-8}
free_gb=$(df -k / | awk 'NR == 2 {printf "%d", $4 / 1048576}')
cores=$(sysctl -n hw.ncpu 2>/dev/null || nproc)
if [ -r /proc/loadavg ]; then
  load=$(cut -d ' ' -f 1 /proc/loadavg)
else
  load=$(sysctl -n vm.loadavg | awk '{print $2}')
fi

fail=0
if [ "$free_gb" -lt "$min_gb" ]; then
  echo "heavy-guard: only ${free_gb} GB free (need ${min_gb}). Run scripts/mac-hygiene.sh first." >&2
  fail=1
fi
if awk -v l="$load" -v c="$cores" 'BEGIN {exit !(l > 2 * c)}'; then
  echo "heavy-guard: load average $load is above 2 x $cores cores. Wait for other jobs to finish." >&2
  fail=1
fi
[ "$fail" = 1 ] || echo "heavy-guard: ok (${free_gb} GB free, load $load, $cores cores)"
exit "$fail"
