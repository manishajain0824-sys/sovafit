#!/usr/bin/env bash
# Tests check-e2e-gating.sh: the real workflows pass, and each edit that could turn the required check `e2e / e2e`
# green without a real e2e run on that head (or run e2e on every PR push) is caught.
# Run: bash scripts/ci/test-e2e-gating.sh
set -u
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
fail=0

if out="$(bash "$here/check-e2e-gating.sh" "$root/.github/workflows" 2>&1)"; then echo "ok   real workflows pass"
else echo "FAIL real workflows: $out"; fail=1; fi

# mutate NAME FILE SED_EXPR: copy the workflows, apply the edit, expect the checker to fail.
mutate() { local name="$1" file="$2" expr="$3" d="$T/$RANDOM$RANDOM"
  mkdir -p "$d" && cp "$root"/.github/workflows/*.yml "$d/"
  sed -i.bak -e "$expr" "$d/$file" && rm -f "$d/$file.bak"
  if cmp -s "$d/$file" "$root/.github/workflows/$file"; then echo "FAIL $name: the edit did not apply (test is stale)"; fail=1; return; fi
  if out="$(bash "$here/check-e2e-gating.sh" "$d" 2>&1)"; then echo "FAIL $name: not caught"; fail=1
  else echo "ok   caught: $name -> ${out%%$'\n'*}"; fi; }

mutate "inner e2e job can be skipped by an input"   e2e.yml       's/^    if: \${{ !cancelled() }}$/    if: ${{ !cancelled() \&\& inputs.full }}/'
mutate "inner e2e job gets always()"                 e2e.yml       's/^    if: \${{ !cancelled() }}$/    if: always()/'
mutate "inner e2e ignores a failed shard"            e2e.yml       "s/needs.e2e-shard.result != 'success'/false/"
mutate "inner e2e ignores a failed admin e2e"        e2e.yml       "s/needs.admin-e2e.result != 'success'/false/"
mutate "inner e2e ignores a failed visual job"       e2e.yml       "s/needs.visual.result != 'success'/false/"
mutate "ci.yml caller runs with always()"           ci.yml        "s/^    if: github.event_name != 'pull_request' ||/    if: always() \&\& github.event_name != 'pull_request' ||/"
mutate "ci.yml caller runs on every PR push"         ci.yml        "s/^    if: github.event_name != 'pull_request' ||.*/    if: true/"
mutate "ci.yml caller drops the same-repo guard"     ci.yml        's/github.event.pull_request.head.repo.full_name == github.repository \&\& startsWith/startsWith/'
mutate "ci.yml caller no longer needs check"         ci.yml        's/^    needs: \[changes, check, mobile-fingerprint\]/    needs: [changes, mobile-fingerprint]/'
mutate "e2e-ready caller gets !cancelled()"          e2e-ready.yml '/^  e2e:$/a\
    if: ${{ !cancelled() }}'
mutate "e2e-ready caller no longer needs changes"    e2e-ready.yml 's/^    needs: \[changes\]$/    needs: []/'
mutate "e2e-ready runs on any added label"           e2e-ready.yml "s/ || github.event.label.name == 'ready-to-ship'//"
mutate "e2e-ready runs without the label"            e2e-ready.yml "/contains(github.event.pull_request.labels.\*.name, 'ready-to-ship')/d"
mutate "e2e-ready runs on drafts"                    e2e-ready.yml '/github.event.pull_request.draft != true/d'
mutate "e2e-ready also runs batch PRs (twice)"       e2e-ready.yml "/startsWith(github.head_ref, 'batch\/')/d"
mutate "e2e-ready triggers on opened (every PR)"     e2e-ready.yml 's/types: \[labeled, synchronize/types: [opened, labeled, synchronize/'
mutate "e2e-ready triggers on unlabeled"             e2e-ready.yml 's/types: \[labeled, synchronize/types: [unlabeled, labeled, synchronize/'
exit $fail
