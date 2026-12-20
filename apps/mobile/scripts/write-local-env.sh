#!/usr/bin/env bash
# Writes apps/mobile/.env.local from the running local Supabase stack.
# Usage: pnpm --filter mobile env:local [host]   (run `pnpm db:start` first)
# The iOS simulator can use the default 127.0.0.1. A real phone (Expo Go) must reach your Mac,
# so pass its LAN IP: pnpm --filter mobile env:local 192.168.1.20
set -euo pipefail
cd "$(dirname "$0")/.."
# PUBLISHABLE_KEY is the local stack's sb_publishable_ key (Supabase CLI 2.4x+); the anon key is the legacy fallback,
# and newer CLIs may print only one of them. `status` exits non-zero when optional services (Studio, …) are stopped
# but still prints the running stack's values, so its exit code is ignored and the values are checked instead.
STATUS="$(supabase status -o env 2>/dev/null || true)"
API_URL=""; ANON_KEY=""; PUBLISHABLE_KEY=""
eval "$(printf '%s\n' "$STATUS" | grep -E '^(API_URL|ANON_KEY|PUBLISHABLE_KEY)=' || true)"
[ -n "$API_URL" ] || { echo "error: the local Supabase stack is not running (run pnpm db:start first)." >&2; exit 1; }
[ -n "$PUBLISHABLE_KEY$ANON_KEY" ] || { echo "error: the local stack printed no publishable or anon key." >&2; exit 1; }
if [ -n "${1:-}" ]; then
  API_URL="$(echo "$API_URL" | sed -E "s#//[^:/]+#//$1#")"
fi
cat > .env.local <<EOT
EXPO_PUBLIC_SUPABASE_URL=$API_URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY
EXPO_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
EOT
echo "Wrote apps/mobile/.env.local ($API_URL)"
