#!/usr/bin/env bash
# Writes apps/admin/.env.local from the running local Supabase stack.
# Usage: pnpm --filter admin env:local   (run `pnpm db:start` first)
#
# Besides the URL and public key:
#   SUPABASE_SECRET_KEY (legacy fallback SUPABASE_SERVICE_ROLE_KEY)  the local stack's (only src/lib/admin-security/store.ts uses it: two-step code tries and
#                              the checked admin sessions)
#   TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY  Cloudflare's always-pass test keys
set -euo pipefail
cd "$(dirname "$0")/.."
eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|PUBLISHABLE_KEY|SECRET_KEY)=')"
# The publishable / secret keys (sb_…) when the CLI prints them; the legacy anon / service_role keys are the fallback
# (docs/runbooks/supabase-api-keys.md).
cat > .env.local <<ENV
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY:-}
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SECRET_KEY=${SECRET_KEY:-}
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
NEXT_PUBLIC_APP_ENV=development
ENV
echo "Wrote apps/admin/.env.local"
