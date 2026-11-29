#!/usr/bin/env bash
# Publishes an over-the-air (JS and images only) update to one EAS Update branch (docs/runbooks/ota-updates.md).
# Usage: pnpm --filter mobile update:staging "Fix the rest timer label"
#        pnpm --filter mobile update:production "Fix the rest timer label" [--yes]
# The update's JS is bundled here, so it gets the same EXPO_PUBLIC_* values a TestFlight build gets: .env.local is
# written exactly like ~/sovafit-ops/testflight/build-upload.sh writes it (Keychain), and put back afterwards.
# Only builds whose native fingerprint matches this checkout receive the update, so it refuses uncommitted changes,
# and production must be published from origin/main. Run `npx -y pnpm@10.34.9 install --frozen-lockfile` first.
set -euo pipefail
cd "$(dirname "$0")/.."
EAS="npx -y eas-cli@27.11.0"
BRANCH=${1:-}
shift || true
YES=""
WORDS=()
for a in "$@"; do
  if [ "$a" = "--yes" ]; then YES=1; else WORDS+=("$a"); fi
done
MESSAGE="${WORDS[*]:-}"
case "$BRANCH" in
  staging|production) ;;
  *) echo "usage: publish-update.sh staging|production \"what changed\" [--yes]" >&2; exit 1 ;;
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

# The env a TestFlight build bundles (build-upload.sh): the production project. Staging updates use it too until the
# separate staging project exists (loud warning below); then give the staging branch that project's values here and
# set STAGING_SUPABASE_URL in plugins/release-env.js, which makes production values a hard error for staging.
PUB=$(security find-generic-password -s caltracker-supabase-staging-publishable-key -w)
case "$PUB" in sb_publishable_*) ;; *) echo "Publishable key missing/invalid in Keychain" >&2; exit 1;; esac
POSTHOG=$(security find-generic-password -s caltracker-posthog-staging-key -w 2>/dev/null || true)
# Shell values would win over .env.local in Metro; drop them so the bundle matches a build.
for v in $(env | sed -n 's/^\(EXPO_PUBLIC_[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$v"; done
BACKUP=""
if [ -f .env.local ]; then BACKUP=$(mktemp); cp .env.local "$BACKUP"; fi
restore() { if [ -n "$BACKUP" ]; then mv "$BACKUP" .env.local; else rm -f .env.local; fi; }
trap restore EXIT
printf 'EXPO_PUBLIC_SUPABASE_URL=https://vfjnnofocxbpnhwpvkva.supabase.co\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nEXPO_PUBLIC_POSTHOG_KEY=%s\nEXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com\n' "$PUB" "$POSTHOG" > .env.local
unset PUB POSTHOG
# The database target follows the branch, never the shell: production updates always build for production.
if [ "$BRANCH" = "production" ]; then export SOVAFIT_RELEASE_TARGET=production; else unset SOVAFIT_RELEASE_TARGET; fi
# Release env check, plus: production must bundle exactly the production Supabase URL; staging must not, once a
# staging project exists (plugins/release-env.js updateTargetProblems).
node plugins/release-env.js . --update-branch "$BRANCH"

FP=$(npx expo-updates runtimeversion:resolve --platform ios 2>/dev/null | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).runtimeVersion)')
echo "Branch: $BRANCH  Commit: $(git rev-parse --short HEAD)  Runtime version (fingerprint): $FP"
echo "Only builds with this fingerprint get it (a build's is in Sovafit.app/EXUpdates.bundle/fingerprint)."
if [ "$BRANCH" = "production" ] && [ -z "$YES" ]; then
  read -r -p "Publish \"$MESSAGE\" to PRODUCTION (every TestFlight phone with this build)? [y/N] " ANSWER
  case "$ANSWER" in y|Y|yes|YES) ;; *) echo "Not published." >&2; exit 1 ;; esac
fi
$EAS update --branch "$BRANCH" --platform ios --message "$MESSAGE"
