#!/usr/bin/env bash
# Points the app at the STAGING Supabase project (the separate free "sovafit-staging" project with made-up data;
# docs/runbooks/environments.md): Debug / simulator builds, and Release builds on update channel `staging` (any build
# not prebuilt with SOVAFIT_UPDATE_CHANNEL=production). A Release build checks its database matches its channel
# (plugins/release-env.js), so TestFlight builds refuse these values. Over-the-air updates don't use this script:
# scripts/publish-update.sh writes .env.local itself for its branch.
# Usage: pnpm --filter mobile env:staging
# Values: the staging URL and publishable key in plugins/release-env.js (both public). No analytics on staging (its
# events would mix with production's).
set -euo pipefail
cd "$(dirname "$0")/.."
URL=$(node -p 'require("./plugins/release-env.js").STAGING_SUPABASE_URL')
KEY=$(node -p 'require("./plugins/release-env.js").STAGING_SUPABASE_PUBLISHABLE_KEY')
cat > .env.local <<EOT
EXPO_PUBLIC_SUPABASE_URL=$URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_POSTHOG_KEY=
EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES=
EOT
echo "Wrote apps/mobile/.env.local (STAGING: $URL). Run 'pnpm --filter mobile env:production' before a TestFlight build."
