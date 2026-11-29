#!/usr/bin/env bash
# Points the app at the PRODUCTION Supabase project: every release (TestFlight) build. Before the production/staging
# split this script was `env:staging` (the project was called caltracker-staging); the values are unchanged.
# Usage: pnpm --filter mobile env:production
# The publishable key (sb_publishable_…) is public (it ships inside every app build) but is not kept in the repo.
# Builds 17 and later use it (docs/runbooks/supabase-api-keys.md). It is read from PROD_SUPABASE_PUBLISHABLE_KEY,
# else the Keychain item caltracker-supabase-production-publishable-key, else the older Keychain item
# caltracker-supabase-staging-publishable-key (which holds the production key), else asked for: copy it from Supabase
# Dashboard -> Project Settings -> API Keys -> "Publishable and secret API keys" -> Publishable key.
# The legacy anon key (eyJ…) is still accepted until the legacy keys are switched off, with a warning.
# The staging project is `env:staging` (write-staging-env.sh); a Release build refuses it (plugins/release-env.js).
set -euo pipefail
cd "$(dirname "$0")/.."
PRODUCTION_URL="https://vfjnnofocxbpnhwpvkva.supabase.co"
keychain() { security find-generic-password -s "$1" -w 2>/dev/null || true; }
KEY=${PROD_SUPABASE_PUBLISHABLE_KEY:-$(keychain caltracker-supabase-production-publishable-key)}
KEY=${KEY:-$(keychain caltracker-supabase-staging-publishable-key)}
if [ -z "$KEY" ]; then
  read -r -p "Paste the PRODUCTION publishable key (starts with sb_publishable_): " KEY
fi
PUBLISHABLE_KEY=""
ANON_KEY=""
case "$KEY" in
  sb_publishable_*) PUBLISHABLE_KEY=$KEY ;;
  sb_secret_*)
    echo "That is a SECRET key. It must never ship in the app: it bypasses every security rule. Copy the Publishable key." >&2
    exit 1 ;;
  eyJ*)
    # A legacy key. The service_role key also starts with eyJ: read its "role" claim and accept only anon.
    ROLE=$(node -e '
      const part = process.argv[1].split(".")[1] || "";
      try { console.log(JSON.parse(Buffer.from(part, "base64url").toString()).role || ""); } catch { console.log(""); }
    ' "$KEY")
    if [ "$ROLE" != "anon" ]; then
      echo "That is not the anon key (its role is '${ROLE:-unknown}'). Copy the Publishable key, never a secret or service_role key." >&2
      exit 1
    fi
    echo "Warning: that is the legacy anon key. It stops working when the legacy keys are switched off; builds from 17 on should use the publishable key." >&2
    ANON_KEY=$KEY ;;
  *) echo "That does not look like a publishable key (it should start with sb_publishable_)." >&2; exit 1 ;;
esac
# Usage analytics: the PostHog project key is public (write-only). Read it from PROD_POSTHOG_KEY or the Keychain item
# caltracker-posthog-staging-key (the production PostHog project, despite the name); without it analytics stays off.
POSTHOG_KEY=${PROD_POSTHOG_KEY:-$(keychain caltracker-posthog-staging-key)}
# Owner/test accounts hidden from analytics reports. Kept out of the repo, and only their SHA-256 hashes go into the
# app (anything EXPO_PUBLIC_ ships inside it). Either ANALYTICS_INTERNAL_EMAIL_HASHES (comma-separated hashes) or the
# plain addresses from ANALYTICS_INTERNAL_EMAILS / the Keychain item caltracker-analytics-internal-emails, hashed here.
# Empty means nobody is internal.
INTERNAL_HASHES=${ANALYTICS_INTERNAL_EMAIL_HASHES:-}
if [ -z "$INTERNAL_HASHES" ]; then
  INTERNAL_EMAILS=${ANALYTICS_INTERNAL_EMAILS:-$(security find-generic-password -s caltracker-analytics-internal-emails -w 2>/dev/null || true)}
  INTERNAL_HASHES=$(node -e '
    const { createHash } = require("node:crypto");
    console.log(process.argv[1].split(",").map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+$/.test(e))
      .map((e) => createHash("sha256").update(e).digest("hex")).join(","));
  ' "$INTERNAL_EMAILS")
fi
cat > .env.local <<EOT
EXPO_PUBLIC_SUPABASE_URL=$PRODUCTION_URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY
EXPO_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
EXPO_PUBLIC_POSTHOG_KEY=$POSTHOG_KEY
EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES=$INTERNAL_HASHES
EOT
echo "Wrote apps/mobile/.env.local (PRODUCTION: $PRODUCTION_URL). Run 'pnpm --filter mobile env:local' to go back to local."
