# Delivery metrics

Read-only tools to measure PR turnaround and CI cost. Only `gh` (GET calls) and `jq`; no credentials beyond your normal `gh auth`, no new services.

- `scripts/metrics/report.sh [--since DATE] [--until DATE] [--repo OWNER/NAME] [--json] [--no-jobs]` prints a markdown table (or JSON) for a window. Default: last 14 days. Dates are `YYYY-MM-DD`, inclusive.
- `scripts/metrics/compare.sh BEFORE_SINCE BEFORE_UNTIL AFTER_SINCE AFTER_UNTIL [--repo R] [--no-jobs]` prints a before/after table with deltas.
- Tests (offline, fake `gh` + fixtures): `pnpm test:metrics`, also part of `pnpm check`.

## Definitions
- **Merged PRs / turnaround:** PRs merged in the window; created->merged, and first review->merged (only PRs that have a review; GitHub does not expose "ready for review" in `gh pr list`). Median and p90 (nearest rank).
- **CI duration:** `CI` workflow runs created in the window, completed, not cancelled/skipped; `startedAt` (else `createdAt`) -> `updatedAt`.
- **CI runs per merged PR:** all `pull_request` CI runs (any status, including reruns and branch updates) on the head branches of PRs merged in the window. Runs are fetched from 14 days before the window.
- **db/e2e skipped fraction:** share of completed in-window CI runs whose db / e2e job was skipped or lasted under 20 s (needs one API call per run; `--no-jobs` skips this and shows n/a).
- **Branch-update merges:** commits titled `Merge branch 'main' ...` inside merged PRs. `gh` returns at most the first 100 commits per PR.
- **Staging deploys per day:** successful `Deploy staging` runs / days in window; n/a if the workflow is not found.

Slow on big windows (one job lookup per run). Empty windows give n/a, never errors.
