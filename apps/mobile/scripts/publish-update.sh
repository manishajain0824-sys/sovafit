#!/usr/bin/env bash
# Publishes an over-the-air (JS and images only) update to one EAS Update branch (docs/runbooks/ota-updates.md).
# Usage: pnpm --filter mobile update:staging "Fix the rest timer label"
#        pnpm --filter mobile update:production "Fix the rest timer label"
# The update bundles the JS here, with apps/mobile/.env.local, exactly like a TestFlight build does, so the same
# release env check runs first (https Supabase URL, publishable key). Run `pnpm --filter mobile env:staging` first.
# Only builds whose native fingerprint matches this checkout receive it; run from the commit you want to ship, after
# `pnpm install --frozen-lockfile`.
set -euo pipefail
cd "$(dirname "$0")/.."
EAS="npx -y eas-cli@27.11.0"
BRANCH=${1:-}
shift || true
MESSAGE=${*:-}
case "$BRANCH" in
  staging|production) ;;
  *) echo "usage: publish-update.sh staging|production \"what changed\"" >&2; exit 1 ;;
esac
if [ -z "$MESSAGE" ]; then
  echo "Add a short message saying what changed, e.g. pnpm --filter mobile update:$BRANCH \"Fix the rest timer label\"" >&2
  exit 1
fi
if ! node -e 'const c=require("./app.json").expo; process.exit(c.extra?.eas?.projectId ? 0 : 1)'; then
  echo "No EAS project yet (app.json extra.eas.projectId). Run \`npx -y eas-cli@27.11.0 init\` first (runbook)." >&2
  exit 1
fi
node plugins/release-env.js .
if [ -n "$(git status --porcelain -- . ../../packages)" ]; then
  echo "Warning: uncommitted changes in the app or packages/ will be part of this update." >&2
fi
echo "Runtime version (fingerprint) of this checkout:"
npx expo-updates fingerprint:generate --platform ios 2>/dev/null | node -e 'console.log("  " + JSON.parse(require("fs").readFileSync(0)).hash)' || true
$EAS update --branch "$BRANCH" --platform ios --message "$MESSAGE"
