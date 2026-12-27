# CI

Best practice: **every pull request runs the full test suite
before it is merged**, and every merge to `main` runs it again before Deploy staging.

## Two-tier CI (F7)

A normal PR push runs only `check` and `db` (`ci.yml`). The full e2e suite (8 web shards + admin + visual) runs:

- on a PR when the label **`ready-to-ship`** is applied (`e2e-ready.yml`, trigger `labeled`), and again on every new head
  while the label stays on (`synchronize`); other labels do nothing;
- on a **batch PR** (`ci.yml`): recognised by its head branch being in this repo and named `batch/*` (what `build-batch.sh`
  creates); the label is not needed there, and `e2e-ready.yml` skips such PRs so only one run exists;
- on push to `main` and on a manual run (`ci.yml`).

`e2e / e2e` stays a required check (with `check`, `db`, `review-record`). On a normal push the caller job is skipped, and a
skipped reusable-workflow call creates **no check run**, so the check stays **pending** (never green by skip) until it has run
on that exact head. Nothing merges untested: a new head has no e2e run, so it is pending again until the label is applied
(or re-applied: remove and add it) or, if the label is already on, until the `synchronize` run finishes. Removing the label
does not leave a stale green on a later head (check runs belong to one sha); the run on an earlier head says nothing about
the new one. Docs-only PRs also wait for the label (the run is then cheap: every suite job skips and the aggregate passes).
No `always()`/`!cancelled()` on the e2e callers. Draft PRs run nothing. Do not label real PRs outside the ship process.

## What runs when

| Event | changes, check, db | Full e2e (8 web shards + admin + visual regression) |
|---|---|---|
| Push to a normal PR | yes (db skipped if the PR doesn't touch supabase/, packages/shared, scripts/ or shared config) | no: `e2e / e2e` stays pending until label `ready-to-ship` is applied (see Two-tier CI) |
| Push to a batch PR (`batch/*`) | yes | yes |
| Label `ready-to-ship` applied (or a new head while it is on) | none (`e2e-ready.yml` only) | yes, on that head |
| Push to `main` (a merge) | yes | yes (Deploy staging waits for this run) |
| Docs-only change (`docs/**`, `*.md`, `.claude/**`) | check only | no: the suite's jobs skip and the aggregate `e2e / e2e` reports success, so the required check isn't left pending |
| Isolated dev-tooling PR (`scripts/batch/**`, `scripts/sessions/**`, `scripts/review-record-eval.sh` and its `.unit.test.ts`, plus docs) | check only (on a PR `check` runs turbo `--affected` plus `test:review-bot`, `test:batch`, `test:sessions`) | no: same skip as docs; `e2e / e2e` still reports success |
| Mobile-only PR (`apps/mobile/**`) | check + fingerprint | no (on `main` a mobile merge still runs db and e2e) |
| Web UI or pages only (`apps/web/src/components/**`, non-sensitive `apps/web/src/app/**`, `public/**`, `e2e/**`) | check + web shards + visual (db: no, admin e2e: no) | web shards and visual only; the admin e2e skips (apps never import each other) |
| Admin UI or pages only (same for `apps/admin`) | check + admin e2e + visual (db: no) | admin e2e and visual only; the web shards skip |
| Web e2e spec file only (`apps/web/e2e/<name>.spec.ts`) | check + web shards (db: no, admin: no, **visual: no**) | that spec plus the smoke set on 1 shard (see "Web spec selection") |
| Visual files only (`apps/web/e2e/visual/**`) | check + visual | visual only |
| Leaf web feature (meals pages, public legal/marketing pages: `scripts/ci/web-feature-map.tsv`) | as web UI only | that feature's specs plus the smoke set on 1 shard |
| Web/admin sensitive paths (`proxy`/`middleware`, `src/lib/**`, `app/api/**`, `app/auth`, `(auth)`, `invite`, `security`, `layout`, `worker`, config, `package.json`, anything else in the app) | yes, incl. db | yes (everything) |
| Draft PR | nothing | nothing; marking it ready for review starts the run |
| Manual run (Actions -> CI -> Run workflow) | yes | yes |

`scripts/ci/classify-changes.sh` decides all of this from the changed files and fails closed (unknown path, workflow,
config, lockfile, packages, supabase, `scripts/ci/**` and any other scripts = everything runs; the tooling allowlist above is the only scripts exception, and a symlink, submodule or file-mode change anywhere, on PRs and pushes to `main`, or a failing `git diff`, runs everything). The PR diff is the PR's own diff against main (the merge's first parent), so an update-from-main doesn't pull main's changes in; nothing is cached across SHAs; renames count with both paths. Feature-level selection (web vs admin, db) is PR-only and only ever narrows within the app paths above; `packages/shared`, `supabase/**`, workflows, `scripts/**`, lockfile, `package.json` files and unknown paths always run everything. The classifier prints `web`, `admin`, `visual` as well as `full`/`db`/`deploy`; `e2e.yml` takes them as inputs and the aggregate `e2e` job reports success when the skipped parts were skipped on purpose. Replay against the last 60 merged PRs: `docs/metrics/ci-selection-replay.md` (`scripts/ci/replay-selection.sh`). Review-Record scope rules (`RISKY_RE`) are unchanged: tooling PRs under risky paths still need `scope=security`. Pushes to `main` use `--main`: only docs and
`.claude` skip; web/admin/mobile merges run db and the whole e2e suite as before (no feature selection). Deploy staging (`plan` job, `plan-staging.sh`) skips
only when nothing deployable changed since the newest commit that passed staging; a skipped commit gets no
`deploy/staging` status, so pass its sha with `allow_unstaged` to promote it. Tests: `scripts/ci/test-*.sh` (run in `check`).

## Reusing the PR's pass on main (shadow only so far)

Every merge repeats on main a round the PR already passed. The plan is to skip the parts that provably passed on the same
files. Step A1 only **measures**: `scripts/ci/reuse-pr-pass.sh` runs as the last step of the `changes` job on a push to main
and writes to the run summary which parts it WOULD reuse. It changes no job output, so every part still runs. Mode is the
one word in `scripts/ci/reuse-mode`: `shadow` (now), `off`, or `on` (not supported yet: treated as no change). Anything
else counts as `off`.

- Proof (any doubt = full round, shown in the summary): one merged same-repo PR into main for this commit; the PR's base was
  never changed and no other PR used its branch; main's old tip is in the PR head and main's files equal the PR head's
  files (checked with git); the part's newest run on that head (`ci.yml` or `e2e-ready.yml`, pull_request, under 24 h old)
  finished green and holds the part's marker step. API error, odd JSON, more than one page or 60 s = full round.
- Marker steps (last steps of the jobs, read only from the Actions runs and jobs API, never from check runs or statuses):
  `Evidence: db full` in `db`; `Evidence: web full` (all specs, all 8 shards), `Evidence: admin full`,
  `Evidence: visual full` in the aggregate `e2e / e2e` job. Their names are checked against the script by
  `scripts/ci/test-reuse-pr-pass.sh`.
- The `changes` job and its two callers got `actions: read` and `pull-requests: read`; nothing else.
- Way back: put `off` in `scripts/ci/reuse-mode`.

## Web spec selection (inside the web shards)

`scripts/ci/select-web-specs.sh` runs after the classifier on PRs and only ever narrows the 8 web shards; it never widens anything the classifier skipped. It picks specs for exactly three kinds of change: a top-level spec file that exists (that spec), a path under a **leaf feature** in `scripts/ci/web-feature-map.tsv`, and paths that no web spec can see (docs, mobile, admin UI/e2e, visual files). The smoke set (`sign-in`, `clients`, `titles`, `ui-audit`, `style-order`, `security-headers`) always runs with them. Everything else is the full suite on 8 shards: unknown paths, `e2e/helpers.ts`, fixtures, config, shared components (`components/ui`, `site`, ...), the client page, auth, billing, security, `lib/**`, `packages/**`, `supabase/**`, workflows, a db-affecting change, a selection that is half the suite or more, pushes to `main`, manual runs and any error. Production deploys follow `main`, whose run is always the whole suite.
- A leaf feature must pass `scripts/ci/check-web-feature-map.mjs` (part of `test-select-web-specs.sh`, run in `check`): nothing outside the feature imports its files, and every web spec that visits one of its routes is listed. A new importer or a new spec visiting the route fails `check` until the map is updated. Add a feature only if it passes; do not add shared components or hubs.
- Shard count follows the selected test count (~140 tests per shard, 1 to 8). The required checks (`check`, `db`, `e2e / e2e`, `review-record`) are unchanged; the aggregate `e2e` job still fails unless every started shard passed.
- Tests: `bash scripts/ci/test-select-web-specs.sh` (fail-closed paths, every spec selects itself, guard failure cases). Replay over 120 merged PRs: `docs/metrics/web-spec-selection-replay.md` (`scripts/ci/replay-web-specs.sh`). Honest read: it saves most on spec-fix and leaf-page PRs; most PRs touch sensitive or shared paths and still run everything.

Workflows: `.github/workflows/ci.yml` (jobs, calls the suite) and `.github/workflows/e2e.yml` (the full e2e suite,
reusable). The visual regression job compares screenshots with committed baselines: docs/runbooks/visual-tests.md.

## Habits

The rules are in `CLAUDE.md` ("CI queue rules"); the reasons are below.

- Test locally first (`pnpm check`, `supabase test db`, the relevant `pnpm test:e2e` specs).
- Open every PR as a draft (drafts run nothing). Mark it ready once, after `pnpm check:stamp` (once the tooling PR adds it; until then `pnpm check`) passed on that exact commit (plus `supabase test db` for DB changes and the e2e specs you touched).
- One push per review round: fix every finding, check locally, push once. Never push while your own run is still going, unless it has already failed.
- Never update a PR from main (`gh pr update-branch`, the Update branch button, merging or rebasing on `origin/main`). "Behind main" is normal. Only the merge session does it, on the PR it merges next.
- WIP cap: at most 2 non-draft PRs per builder chat and 10 non-draft in the repo (not counting `hold`). The chat caps (3 not-ready per chat, 12 in the repo, drafts counted) apply too.
- Run `~/sovafit-ops/bin/ci-queue.sh` before a push or a ready-flip. GREEN: go. AMBER: only fixes to `ready-to-ship` PRs. RED: only the merge session pushes.
- A red check: read it with `ci-fail.sh`. Rerun failed jobs once (`gh run rerun <run id> --failed`), only for an infra or flaky failure, and add a line to `~/sovafit-ops/flakes.log` (date, PR, job, test). A test logged twice in 7 days gets a quarantine PR.
- A newer push cancels the run still in progress for that PR (concurrency). Runs on `main` are never cancelled:
  each merge commit is tested on its own.
- User-facing releases (TestFlight builds, coach announcements) are batched, and so are code merges (see Merge windows).

## Queue discipline (why)
A full push = 14 jobs for ~10 min; the account gets 20 at a time. Two pushes at once queue the third, and the
1-minute `review-record` check waits behind them. Measured 12-15 Dec: 415 job-minutes per merged PR against a floor
of ~172; 40% of PR-side CI was re-runs after "update branch"; 29% of runs were cancelled by a newer push.

## Merge windows
The merge session runs `~/sovafit-ops/bin/batch-plan.sh <ready PRs>` when 4 or more PRs are `ready-to-ship` or 4 hours
have passed, builds one batch (`build-batch.sh --push --open-pr`), waits for its CI, re-checks `review-record` on
the batch head, and merges it with a merge commit. Risky PRs follow, one at a time, with `scripts/merge-train.sh`.
No daily cap on merge trains. Batching stays: up to 8 safe PRs per batch, risky PRs alone, one combined phone check after several trains (changed screens only). Nobody else merges or updates branches during a window (`main-merge` lock).

## Weekly numbers (merge session, Mondays)
`ci-baseline.py --from <7 days ago>`; record in `docs/metrics/`: job-min per merged PR, update-from-main commits per
merged PR, cancelled share, `main` runs per day, p90 wait for the last shard, open non-draft PRs.

## Security properties (keep them)

Every action pinned to a commit SHA; `permissions: contents: read` per job (plus `pull-requests: read` for the path
filter, and `security-events: write` for CodeQL's upload only); `persist-credentials: false` on every checkout, so the
token is not left in `.git/config` for dependency code to read; no `pull_request_target`; no secrets in CI jobs. In
the deploy workflows (`_deploy.yml`), secrets are set per step (never job-level env) and the jobs run in the `staging` or `production` Environment (docs/runbooks/environments.md).

CodeQL (`codeql.yml`) scans the TypeScript/JavaScript and the workflows on PRs, pushes to main and weekly. It is the
"advanced setup", so CodeQL "default setup" in the repo settings must stay off.

## Dependencies

`pnpm-workspace.yaml` holds the supply-chain guards:

- `minimumReleaseAge: 10080`: pnpm only resolves versions published at least 7 days ago. If you need a fix that is
  newer, add the package to `minimumReleaseAgeExclude` in the same PR and say why (remove it once it is a week old).
- `strictDepBuilds: true` with `ignoredBuiltDependencies` (esbuild, workerd, core-js): no dependency install script
  runs, and `pnpm install` fails if a new or updated dependency asks to run one. Decide in the PR: add it to
  `ignoredBuiltDependencies` (works without the script) or `onlyBuiltDependencies` (must run; check what it does).
  If an older checkout's `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS` for the three listed packages, delete
  `node_modules` once and install again (stale install state).
- `overrides`: patched versions of vulnerable transitive packages, each with a comment saying why.

Dependabot (`.github/dependabot.yml`) opens one grouped PR a week for npm minor/patch updates (majors one each) and
one for GitHub Actions, with the same 7-day cooldown. Run `pnpm audit` when reviewing.

## Shard weights (web e2e)

In the e2e, admin and visual jobs `supabase start` runs in the background (`scripts/ci-supabase-bg.sh`) while packages and browsers install; the job waits for it before writing env files. Its ~100 s is mostly image pulls, so about 30 s per job now overlaps the installs (image caching was rejected, see below).

Playwright cuts the ordered test list into 8 contiguous slices whose sizes follow `PWTEST_SHARD_WEIGHTS` in `e2e.yml` (only for the full suite on 8 shards). Dec 26 measurement (4 full runs, 1,208 tests with the quarantine list empty): the test step takes about 50 s plus the tests' summed time divided by 4 workers. With the Dec 10 weights the groups ranged from 527 to 2,275 worker-seconds (median test times), and shard 8's test step took 166-234 s while the slowest took 564-665 s. The new weights give every group 1,654-1,792. Runners differ a lot from run to run, so a real run is never that even: fitted on three runs and tried on the fourth, the slowest group went from about 2,440 to 2,110 worker-seconds on average, about 80 s less waiting. Shard 1's quarantine step (69 and 88 s in two runs) gets shorter while the list is empty; it does not disappear, because the `slow-db` project still runs its 3 tests there.

Re-fit after a large change in the suite (many tests added, removed or quarantined): download the `blob-report-<shard>` artifacts of three or four full runs (within a day of each run: GitHub deletes them after that), take each test's median time, and cut the list order into 8 slices of equal total time; the weights are the number of tests in each slice. Then list each group (`playwright test --list --shard=N/8` with the new `PWTEST_SHARD_WEIGHTS`) and check that together they hold every test exactly once.

Evaluated and not done: **12 shards** would model at ~450 s (-120 s more) but adds 4 jobs per run; queueing already averaged 121 s (max 316 s) when two runs overlapped on Dec 10 (15 jobs against the 20 concurrent-job free limit), so it can lose more than it gains. Revisit if runs rarely overlap (batching PRs). **Supabase image caching**: the image pull is ~53 s of the 100 s start; restoring and loading a ~1.3 GB cache costs about the same.
