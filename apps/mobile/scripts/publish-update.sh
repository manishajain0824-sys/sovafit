#!/usr/bin/env bash
# Publishes an over-the-air (JS and images only) update to one EAS Update branch (docs/runbooks/ota-updates.md).
# Usage: pnpm --filter mobile update:staging "Fix the rest timer label" [--platform ios|android]
#        pnpm --filter mobile update:production "Fix the rest timer label" [--platform ios|android] [--yes]
# --platform picks which phones get the update: ios (the default, unchanged) or android. One platform per run, each
# checked against its own fingerprints in release/live-fingerprints.json ("ios" / "android", per channel), its own
# exported bundle and its own `eas update --platform`. To ship a JS change to both, run it twice (ios, then android).
# Android's bundle gets the same backend values as the iPhone one per branch (below). Before the first Android
# production publish, check they match what the Play build bundled (android-play.yml's PROD_* secrets).
# The update's JS is bundled here with its branch's EXPO_PUBLIC_* values: production gets what a TestFlight build
# gets (.env.local written like ~/sovafit-ops/testflight/build-upload.sh, from the Keychain), staging gets the staging
# project; your .env.local is put back afterwards. The exported bundle is checked (only that branch's Supabase URL)
# before upload. Only builds whose native fingerprint matches this checkout receive the update, so it refuses
# uncommitted changes and a fingerprint not in release/live-fingerprints.json for the branch; production must be
# published from origin/main. Run `npx -y pnpm@10.34.9 install --frozen-lockfile` first.
set -euo pipefail
cd "$(dirname "$0")/.."
EAS="npx -y eas-cli@27.11.0"
BRANCH=${1:-}
shift || true
YES=""
PLATFORM=ios
WORDS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --yes) YES=1 ;;
    --platform) PLATFORM=${2:-}; shift || true ;;
    --platform=*) PLATFORM=${1#--platform=} ;;
    *) WORDS+=("$1") ;;
  esac
  shift || true
done
MESSAGE="${WORDS[*]:-}"
case "$BRANCH" in
  staging|production) ;;
  *) echo "usage: publish-update.sh staging|production \"what changed\" [--platform ios|android] [--yes]" >&2; exit 1 ;;
esac
case "$PLATFORM" in
  ios|android) ;;
  *) echo "--platform must be ios or android (it is \"$PLATFORM\")." >&2; exit 1 ;;
esac
if [ -z "$MESSAGE" ]; then
  echo "Add a short message saying what changed, e.g. pnpm --filter mobile update:$BRANCH \"Fix the rest timer label\"" >&2
  exit 1
fi
if ! node -e 'const c=require("./app.json").expo; process.exit(c.extra?.eas?.projectId ? 0 : 1)'; then
  echo "No EAS project yet (app.json extra.eas.projectId). Run \`npx -y eas-cli@27.11.0 init\` first (runbook)." >&2
  exit 1
fi

# Same commit as the code being shipped: nothing uncommitted (tracked or new) anywhere in the repo.
if [ -n "$(git status --porcelain --untracked-files=normal -- ../..)" ]; then
  echo "Uncommitted changes in the repo; commit or remove them first (they would ship, or change the fingerprint):" >&2
  git status --short -- ../.. >&2
  exit 1
fi
if [ "$BRANCH" = "production" ]; then
  git fetch -q origin main
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
    echo "Production updates are published from origin/main only (HEAD is $(git rev-parse --short HEAD), origin/main is $(git rev-parse --short origin/main))." >&2
    exit 1
  fi
fi

# The runtime version must be a live build's on this channel (release/live-fingerprints.json), or nobody gets it.
FP=$(npx expo-updates runtimeversion:resolve --platform "$PLATFORM" 2>/dev/null | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).runtimeVersion)')
node scripts/update-guards.js fingerprint "$BRANCH" "$FP" "$PLATFORM"

# Each branch bundles its own backend. Production: the env a TestFlight build bundles (build-upload.sh), from the
# Keychain. Staging: the staging project (public values in plugins/release-env.js) and no analytics.
if [ "$BRANCH" = "production" ]; then
  URL=$(node -p 'require("./plugins/release-env.js").PRODUCTION_SUPABASE_URL')
  PUB=$(security find-generic-password -s caltracker-supabase-staging-publishable-key -w)
  POSTHOG=$(security find-generic-password -s caltracker-posthog-staging-key -w 2>/dev/null || true)
else
  URL=$(node -p 'require("./plugins/release-env.js").STAGING_SUPABASE_URL')
  PUB=$(node -p 'require("./plugins/release-env.js").STAGING_SUPABASE_PUBLISHABLE_KEY')
  POSTHOG=""
fi
case "$PUB" in sb_publishable_*) ;; *) echo "Publishable key missing/invalid" >&2; exit 1;; esac
# Shell values would win over .env.local in Metro; drop them so the bundle matches a build.
for v in $(env | sed -n 's/^\(EXPO_PUBLIC_[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$v"; done
BACKUP=""
if [ -f .env.local ]; then BACKUP=$(mktemp); cp .env.local "$BACKUP"; fi
DIST=$(mktemp -d)
restore() { rm -rf "$DIST"; if [ -n "$BACKUP" ]; then mv "$BACKUP" .env.local; else rm -f .env.local; fi; }
trap restore EXIT
printf 'EXPO_PUBLIC_SUPABASE_URL=%s\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nEXPO_PUBLIC_POSTHOG_KEY=%s\nEXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com\n' "$URL" "$PUB" "$POSTHOG" > .env.local
unset URL PUB POSTHOG
# Release env check, plus: the env names exactly this branch's Supabase project (plugins/release-env.js).
node plugins/release-env.js . --update-branch "$BRANCH"

# Bundle here (the same export `eas update` runs) and check what was actually built before anything is uploaded:
# every Supabase URL in the JS must be this branch's (scripts/update-guards.js).
npx expo export --platform "$PLATFORM" --output-dir "$DIST" --dump-sourcemap --dump-assetmap >/dev/null
node scripts/update-guards.js bundle "$BRANCH" "$DIST" "$PLATFORM"

echo "Platform: $PLATFORM  Branch: $BRANCH  Commit: $(git rev-parse --short HEAD)  Runtime version (fingerprint): $FP"
if [ "$BRANCH" = "production" ] && [ -z "$YES" ]; then
  if [ "$PLATFORM" = "ios" ]; then WHO="every TestFlight phone with this build"; else WHO="every Android phone with this Play build"; fi
  read -r -p "Publish \"$MESSAGE\" to PRODUCTION ($WHO)? [y/N] " ANSWER
  case "$ANSWER" in y|Y|yes|YES) ;; *) echo "Not published." >&2; exit 1 ;; esac
fi
# eas-cli 27 (SDK 55+) otherwise stops to ask for --environment (needs a terminal). No EAS environment is wanted: the
# bundle was already made above from this branch's .env.local (--environment would make Expo ignore .env.local).
EAS_UPDATE_SKIP_ENVIRONMENT_CHECK=1 $EAS update --branch "$BRANCH" --platform "$PLATFORM" --message "$MESSAGE" --skip-bundler --input-dir "$DIST"
