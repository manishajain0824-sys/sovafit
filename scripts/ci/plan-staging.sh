#!/usr/bin/env bash
# Prints deploy=<true|false> for Deploy staging. Run in a checkout of SHA with enough first-parent history.
# deploy=false only when everything since the newest commit that already passed staging (a successful `deploy/staging`
# commit status, walking back first-parent up to 50 commits) changed nothing staging deploys. If no such commit is
# found, or any git/API call fails, deploy=true (fail closed). So a skipped docs commit can never hide an earlier,
# still-undeployed code commit. Needs GH_TOKEN and GITHUB_REPOSITORY. Test: scripts/ci/test-plan-staging.sh
set -u
sha="${1:?sha}"
here="$(cd "$(dirname "$0")" && pwd)"
git cat-file -e "$sha^{commit}" 2>/dev/null || { echo "deploy=true"; exit 0; }   # sha not fetched: fail closed
base=""
for c in $(git rev-list --first-parent -n 50 "$sha^" 2>/dev/null); do
  n="$(gh api "repos/$GITHUB_REPOSITORY/commits/$c/statuses?per_page=100" \
        --jq '[.[] | select(.context == "deploy/staging" and .state == "success")] | length' 2>/dev/null)" || n=""
  if [ "$n" = "" ]; then break; fi            # API error: fail closed
  if [ "$n" -gt 0 ]; then base="$c"; break; fi
done
if [ -z "$base" ]; then echo "deploy=true"; exit 0; fi
files="$(git diff --name-only --no-renames "$base" "$sha")" || { echo "deploy=true"; exit 0; }
printf '%s\n' "$files" | bash "$here/classify-changes.sh" | grep '^deploy='
