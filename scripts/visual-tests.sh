#!/usr/bin/env bash
# Visual (screenshot) regression tests: docs/runbooks/visual-tests.md.
#
#   bash scripts/visual-tests.sh            compare with the committed baselines
#   bash scripts/visual-tests.sh --update   write new baselines (review the diff before committing)
#
# Extra arguments go to `playwright test` (e.g. -g "home"). The browser always runs in the official Playwright Docker
# image, at the exact @playwright/test version of apps/web/package.json, as linux/amd64: the same pixels on a Mac, on a
# Linux laptop and in CI. Needs Docker, local Supabase (`pnpm db:start`) and a reset database for the admin pictures
# (VISUAL_RESET_DB=1 resets it first). Locally it runs under the shared heavy-work and local-database locks.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
bash scripts/assert-not-production.sh || exit 1   # refuses production

version="$(node -p "require('./apps/web/package.json').devDependencies['@playwright/test']")"
# The image is pinned by its linux/amd64 digest, so a re-pushed tag can never change the pixels. Upgrading Playwright:
# `docker buildx imagetools inspect mcr.microsoft.com/playwright:v<new>-noble`, copy the linux/amd64 digest here with
# the new version, then re-make the baselines (docs/runbooks/visual-tests.md).
pinned_version="1.64.1"
pinned_digest="sha256:ee15712262f017b8157421b212b12099146645f44b1bc5c0514cbbe6a229b1d0"
if [[ "$version" != "$pinned_version" ]]; then
  echo "@playwright/test is $version but scripts/visual-tests.sh pins the browser image of $pinned_version: update pinned_version and pinned_digest." >&2
  exit 1
fi
image="mcr.microsoft.com/playwright:v${version}-noble@${pinned_digest}"
port="${VISUAL_BROWSER_PORT:-3333}"
name="sovafit-visual-browser-${port}"

update=()
args=()
for a in "$@"; do
  if [[ "$a" == "--update" ]]; then update=(--update-snapshots)
  elif [[ "$a" != "--" ]]; then args+=("$a"); fi
done

if [[ -z "${VISUAL_LOCKED:-}" && -z "${CI:-}" && "$(uname)" == "Darwin" ]]; then
  # Mac safety: one heavy job and one user of a local database at a time. The database lock is the one of the stack
  # this checkout runs on (apps/mobile/scripts/e2e-own.sh): the usual /tmp/sovafit-localdb.lock for the default stack.
  export VISUAL_LOCKED=1
  # shellcheck source=apps/mobile/scripts/e2e-own.sh
  source apps/mobile/scripts/e2e-own.sh
  api_url=""
  eval "$(apps/mobile/scripts/local-supabase-env.sh 2>/dev/null | grep '^API_URL=' | sed 's/^API_URL=/api_url=/' || true)"
  exec lockf -k /tmp/sovafit-heavy.lock lockf -k "$(e2e_db_lock "${api_url##*:}")" bash "$0" "$@"
fi

if [[ -n "${VISUAL_RESET_DB:-}" ]]; then
  supabase db reset
  bash scripts/reload-auth-templates.sh
fi

# Ports of their own, so a developer's `next dev` on 3000/3100 is never in the way (CI sets its own).
export E2E_WEB_PORT="${E2E_WEB_PORT:-3350}"
export E2E_ADMIN_PORT="${E2E_ADMIN_PORT:-3450}"

# The pictures are of the production build (CI builds in its own step). VISUAL_SKIP_BUILD=1 reuses the last build.
if [[ -z "${CI:-}" && -z "${VISUAL_SKIP_BUILD:-}" ]]; then
  pnpm --filter web build
  [[ -n "${VISUAL_WEB_ONLY:-}" ]] || pnpm --filter admin build
fi

docker rm -f "$name" >/dev/null 2>&1 || true
echo "Starting the Linux browser ($image) on port $port"
docker run -d --rm --name "$name" --platform linux/amd64 --init --ipc=host -p "127.0.0.1:${port}:${port}" -w /home/pwuser --user pwuser "$image" \
  /bin/sh -c "npx -y playwright@${version} run-server --port ${port} --host 0.0.0.0" >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT

for _ in $(seq 1 120); do
  if curl -s -o /dev/null "http://127.0.0.1:${port}/"; then break; fi
  sleep 1
done
export VISUAL_WS_ENDPOINT="ws://127.0.0.1:${port}/"

status=0
(cd apps/web && ./node_modules/.bin/playwright test -c playwright.visual.config.ts ${update[@]+"${update[@]}"} ${args[@]+"${args[@]}"}) || status=$?
if [[ -z "${VISUAL_WEB_ONLY:-}" ]]; then
  (cd apps/admin && ./node_modules/.bin/playwright test -c playwright.visual.config.ts ${update[@]+"${update[@]}"} ${args[@]+"${args[@]}"}) || status=$?
fi
exit "$status"
