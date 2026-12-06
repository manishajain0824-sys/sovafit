#!/usr/bin/env bash
# Writes apps/web/.env.local from the running local Supabase stack.
# Usage: pnpm --filter web env:local   (run `pnpm db:start` first)
#
# Keys: the publishable / secret keys (sb_…) when the CLI prints them, with the legacy anon / service_role keys as the
# fallback the app also accepts (docs/runbooks/supabase-api-keys.md). CI's e2e runs therefore use the new keys.
# Coach sign-in security (docs/runbooks/coach-signin-security.md) needs, besides the URL and public key:
#   SUPABASE_SECRET_KEY        the local stack's (only lib/coach-security/store.ts uses it)
#   TRUSTED_DEVICE_SECRET      signs the trusted-device and session-step cookies (random per checkout)
#   RECOVERY_CODE_PEPPER       keys the recovery-code hashes (random per checkout; a new one voids existing codes)
#   TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY  Cloudflare's always-pass test keys
# Existing secrets are kept, so re-running this doesn't sign you out or void your local recovery codes.
set -euo pipefail
cd "$(dirname "$0")/.."
eval "$(supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|PUBLISHABLE_KEY|SECRET_KEY)=')"
keep() { [ -f .env.local ] && grep -E "^$1=" .env.local | head -1 | cut -d= -f2- || true; }
random() { node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))"; }
TRUSTED_DEVICE_SECRET="$(keep TRUSTED_DEVICE_SECRET)"; TRUSTED_DEVICE_SECRET="${TRUSTED_DEVICE_SECRET:-$(random)}"
RECOVERY_CODE_PEPPER="$(keep RECOVERY_CODE_PEPPER)"; RECOVERY_CODE_PEPPER="${RECOVERY_CODE_PEPPER:-$(random)}"
cat > .env.local <<ENV
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY:-}
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SECRET_KEY=${SECRET_KEY:-}
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
TRUSTED_DEVICE_SECRET=$TRUSTED_DEVICE_SECRET
RECOVERY_CODE_PEPPER=$RECOVERY_CODE_PEPPER
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
ENV
echo "Wrote apps/web/.env.local"
