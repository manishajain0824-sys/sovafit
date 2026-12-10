# PR batching (dry-run helper)

Releases are expensive, so approved PRs ship together. `batch-plan.sh` tells the coordinator what can go together. **It only reads.** It never merges, admin-merges, posts Review-Records, comments, labels or updates branches.

```bash
~/sovafit-ops/bin/batch-plan.sh 310 311 312      # live, from GitHub (gh GET calls only)
bash scripts/batch/batch-plan.sh --input saved.json   # offline, same report
```

## What it reports
1. **Ready**: open, base `main`, every required check green (all except `review-record`), a `Review-Record ... verdict=approve` for the *current* head with a passing `review-record` check, no `hold` label. A security-path PR also needs `scope=full|security`.
2. **File overlap** between the PRs, and migrations that clash (same file or same timestamp).
3. **Merge order**: non-risky first (by migration timestamp, then fewest files), risky last.
4. **Batch groups**: one batch for non-risky ready PRs; each risky PR alone. Risky = migrations, auth, billing, security (`.github`, `supabase/functions`, `scope=security`), or owner-waiting (draft, `hold`/`owner-decision` labels).
5. **Impact**: which merges force other PRs to update-branch and re-run CI (shared files; plus the general "behind main" effect).

## How to use
- Run it, then build the batch PR from group A, review once, release once.
- Re-run after any push: a new head makes its record stale and the PR not ready.
- It decides nothing. Merging stays with the coordinator through the normal flow (owner decision C: no auto-merge). Waiting for CI: `ci-watch-pr.sh <pr>`; one PR's status: `ship.sh <pr>`.
- Limits: `gh` lists at most 100 files per PR; the helper trusts the `review-record` check for author validity.

## Build the integration branch (attended)
`scripts/batch/build-batch.sh [--push] [--open-pr] <pr>...` takes the `main-merge` lock, runs the planner, and merges each ready, non-risky PR's exact head sha (`--no-ff`, planner order, max 8) onto a fresh `batch/<yyyymmdd>-<n>` from the `origin/main` tip. A conflicting member is dropped, never resolved. Risky PRs (the `RISKY_RE` list in `review-record-eval.sh`, so `scripts/`, `.github/`, migrations, auth, billing...) are refused.
- **Default is a dry run**: local only, prints the `Batch-Members: #a@<sha> ...` line, removes its branch.
- `--push` re-checks every member head and the `main` tip first, aborts if any moved, then pushes (no force). `--open-pr` (needs `--push`) opens the PR with that line in the body.
- Merge the integration PR with a **merge commit**, not squash, so members close by themselves. It never merges, approves or posts records. The `review-record` workflow applies the batch carry rule (rule 3 in `review-record-eval.sh`): see below.

Tests: `pnpm test:batch` (part of `pnpm check`).

## How `review-record` treats an integration PR
- If the PR body has exactly one line `Batch-Members: #a@<40-hex> #b@<40-hex> ...` (1 to 8 distinct PRs), `scripts/review-record-members.sh` parses it strictly (the body is untrusted: read from a file, any other shape is refused and the check fails). For each member the workflow reads that PR's base branch and current head from the API and collects its Review-Records (writers and the reviewer bot only, same as for the PR itself).
- The check goes green only if rule 3 holds: every member sha is still its PR's head, targets `main`, has an approve record, nothing is hand-edited or conflict-resolved, and no risky path is touched. Anything else (including an API error) fails, and then the integration head needs its own Review-Record.
- A PR without a `Batch-Members:` line is judged exactly as before. No new permissions or secrets; unattended merge stays disabled.
- A member that gets a new push, or a fix-first, turns the check red: rebuild the batch.
- Only OPEN member PRs count: a closed or merged member is refused when the check runs. Only a `Review-Record:` comment or a push on a member PR re-runs the check of every open PR that lists it in `Batch-Members:` (so a later fix-first or a new member head turns the integration PR red). Closing a member does not trigger a re-run.
- **Immediately before landing:** re-run the latest `Review record` workflow run for the integration PR (or post a comment containing `Review-Record:`), and confirm the `review-record` status has a NEW time on the current head and is still green. Merge only then.
