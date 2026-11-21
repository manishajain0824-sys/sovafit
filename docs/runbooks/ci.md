# CI and the Actions minutes budget

The repo is private on GitHub's free plan: **2,000 Actions minutes a month**. One full CI run costs about 56 billed
minutes (9 jobs, 4 of them e2e shards), so the expensive part runs only when it is worth it.

## What runs when

| Event | changes, check, db | Full e2e (4 web shards + admin) |
|---|---|---|
| Push to a PR (default) | yes (db skipped if the PR doesn't touch supabase/, packages/shared, scripts/ or shared config) | **no** |
| PR with the `full-ci` label | yes | yes, once when the label is added, then on every later push |
| Push to `main` (a merge) | yes | yes (Deploy staging waits for this run) |
| Push to `main` that changes only docs (`docs/**`, `*.md`) | check only | no |
| Manual run (Actions -> CI -> Run workflow) | yes | yes |

Workflows: `.github/workflows/ci.yml` (the cheap jobs, and calls the suite), `.github/workflows/e2e.yml` (the full e2e
suite, reusable) and `.github/workflows/ci-full-label.yml` (starts the suite when the label is added).

## Running the full suite on a PR

Before merging anything that changes app behaviour, run the full suite once:

```bash
gh pr edit <PR number> --add-label full-ci
```

Add the label when the PR is ready (after the last planned push), so the suite runs once instead of on every push.
Remove it with `gh pr edit <PR number> --remove-label full-ci` if more pushes are coming.

## Rules that save minutes

- Test locally first (`pnpm check`, `supabase test db`, the relevant `pnpm test:e2e` specs). CI is not for debugging.
- Batch commits and push once.
- A flake: rerun **only the failed job** (`gh run rerun <run id> --failed`), never the whole workflow.
- A newer push cancels the run still in progress for that branch (concurrency), including a label-started e2e run.

## Security properties (keep them)

Every action pinned to a commit SHA; `permissions: contents: read` (plus `pull-requests: read` for the path filter);
no `pull_request_target`; no secrets in CI jobs.
