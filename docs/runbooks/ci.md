# CI

The repo is public, so GitHub Actions minutes are free. Best practice: **every pull request runs the full test suite
before it is merged**, and every merge to `main` runs it again before Deploy staging.

## What runs when

| Event | changes, check, db | Full e2e (4 web shards + admin) |
|---|---|---|
| Push to a PR | yes (db skipped if the PR doesn't touch supabase/, packages/shared, scripts/ or shared config) | yes |
| Push to `main` (a merge) | yes | yes (Deploy staging waits for this run) |
| Docs-only change (`docs/**`, `*.md`) | check only | no |
| Manual run (Actions -> CI -> Run workflow) | yes | yes |

Workflows: `.github/workflows/ci.yml` (jobs, calls the suite) and `.github/workflows/e2e.yml` (the full e2e suite,
reusable).

## Habits

- Test locally first (`pnpm check`, `supabase test db`, the relevant `pnpm test:e2e` specs).
- Keep PRs small and focused; merge to staging when reviewed and green.
- A flake: rerun only the failed job (`gh run rerun <run id> --failed`) and log the flaky test in the backlog.
- A newer push cancels the run still in progress for that branch (concurrency).
- User-facing releases (TestFlight builds, coach announcements) are batched; code merges are not.

## Security properties (keep them)

Every action pinned to a commit SHA; `permissions: contents: read` (plus `pull-requests: read` for the path filter);
no `pull_request_target`; no secrets in CI jobs.
