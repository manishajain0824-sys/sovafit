#!/usr/bin/env bash
# Deploy or type-check every Edge Function (the list comes from scripts/edge-functions.ts, which fails when a function
# directory can't be deployable). Use the pnpm wrappers so the shared code is synced first:
#   pnpm functions:deploy [--project-ref <ref>]    pnpm functions:check
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-}"
shift || true
# A failure here stops the script (set -e), so an empty list can never reach `supabase functions deploy`.
names="$(node scripts/edge-functions.ts)"
[ -n "$names" ] || { echo "::error::No Edge Functions found to $mode." >&2; exit 1; }
case "$mode" in
  deploy)
    echo "Deploying Edge Functions: $names"
    # shellcheck disable=SC2086 # names is a space-separated list of validated function names
    supabase functions deploy $names "$@"
    ;;
  check)
    files=()
    for n in $names; do files+=("supabase/functions/$n/index.ts"); done
    deno check --config supabase/functions/deno.json "${files[@]}" "$@"
    ;;
  *)
    echo "Usage: bash scripts/functions.sh deploy|check [args]" >&2
    exit 2
    ;;
esac
