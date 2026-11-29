#!/usr/bin/env bash
# Points the app at the STAGING Supabase project (the separate free "sovafit-staging" project with made-up data;
# docs/runbooks/environments.md). For Debug / simulator builds only: a Release (TestFlight) build refuses these values
# (plugins/release-env.js) unless SOVAFIT_RELEASE_TARGET=staging is set for a future separate "Sovafit Test" app.
# Release builds use `pnpm --filter mobile env:production`. Over-the-air updates don't use this script either:
# scripts/publish-update.sh writes .env.local itself for its branch. When the staging project exists, also set
# STAGING_SUPABASE_URL in plugins/release-env.js and the staging values in publish-update.sh.
# Usage: pnpm --filter mobile env:staging
# Values (both public, not kept in the repo): the project URL from STAGING_SUPABASE_URL or the Keychain item
# sovafit-staging-supabase-url, and the publishable key from STAGING_SUPABASE_PUBLISHABLE_KEY or the Keychain item
# sovafit-staging-publishable-key; else asked for. No analytics on staging (its events would mix with production's).
set -euo pipefail
cd "$(dirname "$0")/.."
PRODUCTION_REF="vfjnnofocxbpnhwpvkva"
keychain() { security find-generic-password -s "$1" -w 2>/dev/null || true; }
URL=${STAGING_SUPABASE_URL:-$(keychain sovafit-staging-supabase-url)}
if [ -z "$URL" ]; then
  read -r -p "Paste the STAGING project URL (https://<ref>.supabase.co): " URL
fi
case "$URL" in
  *"$PRODUCTION_REF"*) echo "That is the PRODUCTION project. Use 'pnpm --filter mobile env:production' for it." >&2; exit 1 ;;
esac
if ! printf '%s' "$URL" | grep -Eq '^https://[a-z]{20}\.supabase\.co$'; then
  echo "That does not look like a Supabase project URL (https://<20-letter ref>.supabase.co)." >&2
  exit 1
fi
KEY=${STAGING_SUPABASE_PUBLISHABLE_KEY:-$(keychain sovafit-staging-publishable-key)}
if [ -z "$KEY" ]; then
  read -r -p "Paste the STAGING publishable key (starts with sb_publishable_): " KEY
fi
case "$KEY" in
  sb_publishable_*) ;;
  sb_secret_*)
    echo "That is a SECRET key. It must never ship in the app: it bypasses every security rule. Copy the Publishable key." >&2
    exit 1 ;;
  *) echo "That does not look like a publishable key (it should start with sb_publishable_; staging has no legacy keys)." >&2; exit 1 ;;
esac
cat > .env.local <<EOT
EXPO_PUBLIC_SUPABASE_URL=$URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_POSTHOG_KEY=
EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES=
EOT
echo "Wrote apps/mobile/.env.local (STAGING: $URL). Debug builds only; run 'pnpm --filter mobile env:production' before a release."
