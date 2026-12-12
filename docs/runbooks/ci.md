# CI

The repo is public, so GitHub Actions minutes are free. Best practice: **every pull request runs the full test suite
before it is merged**, and every merge to `main` runs it again before Deploy staging.

## What runs when

| Event | changes, check, db | Full e2e (8 web shards + admin + visual regression) |
|---|---|---|
| Push to a PR | yes (db skipped if the PR doesn't touch supabase/, packages/shared, scripts/ or shared config) | yes |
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

## Web spec selection (inside the web shards)

`scripts/ci/select-web-specs.sh` runs after the classifier on PRs and only ever narrows the 8 web shards; it never widens anything the classifier skipped. It picks specs for exactly three kinds of change: a top-level spec file that exists (that spec), a path under a **leaf feature** in `scripts/ci/web-feature-map.tsv`, and paths that no web spec can see (docs, mobile, admin UI/e2e, visual files). The smoke set (`sign-in`, `clients`, `titles`, `ui-audit`, `style-order`, `security-headers`) always runs with them. Everything else is the full suite on 8 shards: unknown paths, `e2e/helpers.ts`, fixtures, config, shared components (`components/ui`, `site`, ...), the client page, auth, billing, security, `lib/**`, `packages/**`, `supabase/**`, workflows, a db-affecting change, a selection that is half the suite or more, pushes to `main`, manual runs and any error. Production deploys follow `main`, whose run is always the whole suite.
- A leaf feature must pass `scripts/ci/check-web-feature-map.mjs` (part of `test-select-web-specs.sh`, run in `check`): nothing outside the feature imports its files, and every web spec that visits one of its routes is listed. A new importer or a new spec visiting the route fails `check` until the map is updated. Add a feature only if it passes; do not add shared components or hubs.
- Shard count follows the selected test count (~140 tests per shard, 1 to 8). The required checks (`check`, `db`, `e2e / e2e`, `review-record`) are unchanged; the aggregate `e2e` job still fails unless every started shard passed.
- Tests: `bash scripts/ci/test-select-web-specs.sh` (fail-closed paths, every spec selects itself, guard failure cases). Replay over 120 merged PRs: `docs/metrics/web-spec-selection-replay.md` (`scripts/ci/replay-web-specs.sh`). Honest read: it saves most on spec-fix and leaf-page PRs; most PRs touch sensitive or shared paths and still run everything.

Workflows: `.github/workflows/ci.yml` (jobs, calls the suite) and `.github/workflows/e2e.yml` (the full e2e suite,
reusable). The visual regression job compares screenshots with committed baselines: docs/runbooks/visual-tests.md.

## Habits

- Test locally first (`pnpm check`, `supabase test db`, the relevant `pnpm test:e2e` specs).
- Keep PRs small and focused; merge to staging when reviewed and green.
- Fewer pushes beat faster tests: PRs average ~3 CI runs each (Dec 9 baseline) and every extra run overlaps other runs and queues (avg 121 s, max 316 s on Dec 10). Keep the PR a draft (drafts run nothing) until `pnpm check` and the relevant e2e specs pass locally, then mark it ready; batch review fixes into one push.
- A flake: rerun only the failed job (`gh run rerun <run id> --failed`) and log the flaky test in the backlog.
- A newer push cancels the run still in progress for that PR (concurrency). Runs on `main` are never cancelled:
  each merge commit is tested on its own.
- User-facing releases (TestFlight builds, coach announcements) are batched; code merges are not.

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

In the e2e, admin and visual jobs `supabase start` runs in the background (`scripts/ci-supabase-bg.sh`) while packages and browsers install; the job waits for it before writing env files. Its ~100 s is mostly image pulls; caching the images (~9 GB unpacked) would cost about as much to restore and crowd the 10 GB cache.

Playwright cuts the ordered test list into 8 contiguous slices whose sizes follow `PWTEST_SHARD_WEIGHTS` in `e2e.yml` (only for the full suite on 8 shards). Dec 10 measurement (2 full runs, 972 tests): a shard job is about 209 s fixed (Supabase start ~100 s, install and build ~90 s, test startup ~19 s) plus the tests' summed time divided by 4 workers; shard 1 also runs the quarantined tests (+114 s). The old weights left shard 8 at ~2000 worker-seconds against ~1430 on average (modelled 703 s; observed 685-725 s). The new weights equalise the modelled job time at ~570 s (-130 s on the slowest shard). Re-fit after a large change in the suite: take per-test durations from the `End-to-end tests` logs of a full run and cut the ordered list so each slice has equal modelled time.

Evaluated and not done: **12 shards** would model at ~450 s (-120 s more) but adds 4 jobs per run; queueing already averaged 121 s (max 316 s) when two runs overlapped on Dec 10 (15 jobs against the 20 concurrent-job free limit), so it can lose more than it gains. Revisit if runs rarely overlap (batching PRs). **Supabase image caching**: the image pull is ~53 s of the 100 s start; restoring and loading a ~1.3 GB cache costs about the same.
