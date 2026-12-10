#!/usr/bin/env bash
# Offline tests for report.sh / compare.sh with a fake read-only `gh` serving fixtures. Run: bash scripts/metrics/test/run.sh
set -uo pipefail
here=$(cd "$(dirname "$0")/.." && pwd); F="$here/test/fixtures"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat > "$T/bin/gh" <<'G'
#!/usr/bin/env bash
case "$1 $2" in
  "repo view") echo "o/r";;
  "pr list") [ -n "${FAKE_EMPTY:-}" ] && echo '[]' || cat "$FAKE_DIR/prs.json";;
  "run list") [ -n "${FAKE_EMPTY:-}" ] && { echo '[]'; exit 0; }; case "$*" in *"Deploy staging"*) [ -n "${FAKE_NODEPLOY:-}" ] && exit 1; cat "$FAKE_DIR/deploys.json";; *) cat "$FAKE_DIR/runs.json";; esac;;
  "api repos/o/r/actions/runs/"*) id=${2#repos/o/r/actions/runs/}; id=${id%%/*}; f="$FAKE_DIR/jobs_$id.json"; [ -f "$f" ] && cat "$f" || exit 1;;
  *) echo "FAKE gh: unknown/write call refused: $*" >&2; exit 99;;
esac
G
chmod +x "$T/bin/gh"; export PATH="$T/bin:$PATH" FAKE_DIR="$F"
pass=0; failn=0
ok() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else failn=$((failn+1)); echo "FAIL $1 (got '$2' want '$3')"; fi; }
J=$("$here/report.sh" --since 2026-12-01 --until 2026-12-07 --repo o/r --json)
g() { jq -r "$1" <<<"$J"; }
ok "merged count (outside window excluded)" "$(g .merged_prs)" 3
ok "ttm median" "$(g .pr_turnaround_created_to_merged_hours.median)" 2
ok "ttm p90" "$(g .pr_turnaround_created_to_merged_hours.p90)" 4
ok "review->merged median (only PRs with review)" "$(g .pr_turnaround_first_review_to_merged_hours.median)" 1
ok "review n" "$(g .pr_turnaround_first_review_to_merged_hours.n)" 1
ok "ci median (cancelled+running excluded)" "$(g .ci_duration_minutes.median)" 25
ok "ci p90" "$(g .ci_duration_minutes.p90)" 40
ok "ci n" "$(g .ci_duration_minutes.n)" 4
ok "ci runs per merged PR" "$(g .ci_runs_per_merged_pr)" 1.33
ok "db skipped (skipped or <20s)" "$(g .skipped_fraction.db)" 0.75
ok "e2e skipped" "$(g .skipped_fraction.e2e)" 0.25
ok "branch update merges total" "$(g .branch_update_merges.total)" 1
ok "branch update per PR" "$(g .branch_update_merges.per_pr)" 0.33
ok "staging deploys total (success only)" "$(g .staging_deploys.total)" 2
ok "staging per day" "$(g .staging_deploys.per_day)" 0.29
ok "markdown output" "$("$here/report.sh" --since 2026-12-01 --until 2026-12-07 --repo o/r | grep -c 'Merged PRs | 3')" 1
ok "--no-jobs gives n/a skip" "$("$here/report.sh" --since 2026-12-01 --until 2026-12-07 --repo o/r --no-jobs --json | jq -r .skipped_fraction.db)" null
# empty window / missing workflow
J=$(FAKE_EMPTY=1 "$here/report.sh" --since 2026-12-01 --until 2026-12-07 --repo o/r --json)
ok "empty: zero PRs" "$(g .merged_prs)" 0; ok "empty: null median" "$(g .ci_duration_minutes.median)" null; ok "empty: null runs/PR" "$(g .ci_runs_per_merged_pr)" null
J=$(FAKE_NODEPLOY=1 "$here/report.sh" --since 2026-12-01 --until 2026-12-07 --repo o/r --json)
ok "no deploy workflow: per_day null" "$(g .staging_deploys.per_day)" null
"$here/report.sh" --since nonsense >/dev/null 2>&1; ok "bad date rejected" "$?" 2
C=$("$here/compare.sh" 2026-12-01 2026-12-07 2026-12-01 2026-12-07 --repo o/r)
ok "compare table row" "$(grep -c '| Merged PRs | 3 | 3 | 0 |' <<<"$C")" 1
ok "compare empty window" "$(FAKE_EMPTY=1 "$here/compare.sh" 2026-12-01 2026-12-07 2026-12-08 2026-12-14 --repo o/r | grep -c 'n/a')" 9
echo "passed $pass, failed $failn"; [ "$failn" = 0 ]
