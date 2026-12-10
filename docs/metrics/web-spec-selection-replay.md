# Web spec selection replay (feature-level, inside the web e2e shards)

Replay of the last 120 merged PRs (#164 to #333, Dec 2026) through `scripts/ci/classify-changes.sh` and `scripts/ci/select-web-specs.sh`
(PR mode) by `scripts/ci/replay-web-specs.sh`. "Before" = the classifier on `main` before this change (web PRs run all 8 shards;
a spec-only PR also ran visual). File lists come from `gh api repos/{owner}/{repo}/pulls/<n>/files` (read-only, renames counted with both paths).

## Result (honest read)

- **4 of 120 PRs run fewer web specs** (all 4 are in the table below). They are spec-only e2e fixes and leaf pages (legal/marketing pages, meals).
  Each goes from 8 shards to 1, and a spec-only PR also skips the visual job: about 9 to 5 min wall, 78 to 6 runner-minutes (the privacy-page PR, which still runs visual: 9 to 8 / 78 to 14).
- **Everything else is unchanged on purpose.** Of the 75 PRs that run the web shards, 66 also run the db job because they touch
  `.github/workflows/**` (20 first paths), `packages/shared` (19), `apps/web/src/lib/**` (12), `package.json`/lockfile (6), auth/mfa or other
  sensitive paths. The brief keeps those at full testing (auth, billing, security, database, infrastructure), so they stay at 8 shards.
  The 9 db-free web PRs are mostly the client page (`(coach)/clients/**`), which almost every spec visits, and e2e helpers (imported by 115 specs).
- Net over the 120 PRs (time model below): **wall minutes 769 to 762 (-1%), runner minutes 6904 to 6654 (-3.6%)**. The saving is real on spec-fix PRs
  (frequent this week: #241, #304, #325) and small overall. Do not expect more from selection alone; the next big lever is test speed, not test choice.
- Independent safety check (does not use the selector): every narrowed PR touched only docs, mobile, admin UI/e2e, visual files, web spec files or a leaf feature, and every
  changed spec is in the selection. Flag column: all `ok`.

## Time model

Measured on 6 recent PR runs (Dec 9): a web shard is ~180 s of setup (Supabase start, install, build) plus ~3.0 s per test; 8 shards ran 443-725 s (avg ~590 s).
Admin e2e 320 s, visual 315 s, db 235 s, check ~80 s. Wall = slowest parallel job; runner minutes = sum of jobs. Estimates, not billing data.

## Narrowed PRs

Review fixes (Opus security review): the map's route check also catches a route reached through a nav link (branding, library-menu-themes, phone-nav...), so meals and public-site run those specs too; admin app pages no longer narrow the web specs.

| PR | Title | Files | web specs | shards | admin | visual | db | Before: wall / runner min | After: wall / runner min | Flag |
|---|---|---|---|---|---|---|---|---|---|---|
| #325 | fix(e2e): calendar remove-program test depends o | 1 | 7/118 | 1 | false | false | false | 9 / 78 | 5 / 7 | ok |
| #304 | test(e2e): give Saved and Post comment waits 30  | 1 | 7/118 | 1 | false | false | false | 9 / 78 | 5 / 6 | ok |
| #258 | docs(web): privacy page lists the Apple Health r | 2 | 13/118 | 1 | false | true | false | 9 / 78 | 8 / 14 | ok |
| #241 | test(e2e): more time for three slow session spec | 3 | 9/118 | 1 | false | false | false | 9 / 78 | 5 / 6 | ok |

Full table: `scripts/ci/replay-web-specs.sh <dir> <list.json> <old-classify.sh>` (inputs as in `docs/metrics/ci-selection-replay.md`).
