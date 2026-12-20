# Sovafit

Coaching platform: coaches build and assign workout programs, log in-person sessions, track client progress (InBody), message clients and run a private community. Clients log workouts, earn badges and share them.

- **Design spec (source of truth):** `docs/superpowers/specs/2026-11-03-coaching-app-design.md`
- **Domain:** sovafit.app (staging and a few internal names still use the old "CalTracker" / caltracker.app names; see docs/product-decisions.md)
- **Product owner** is not a developer: explain decisions in plain language; ask before anything hard to reverse or outward-facing.

## Git and GitHub
- `main` is protected. Never commit or push directly to it; all work goes through a pull request. Never force-push to `main`.
- Branches: `feature/`, `fix/`, `chore/`, `docs/` + short name. Commits: Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`), imperative, one logical change each.
- Only commit, push or open PRs when the product owner asked in the current task.
- PR description: what changed, why, how tested, what the owner should try on their phone.
- Never commit secrets: use `.env.local` (git-ignored), document variables in `.env.example`.

## CI queue rules (owner, Dec 2026; numbers in ~/sovafit-ops/reviews/ci-bottleneck-fable.md)
GitHub runs 20 jobs at once for the whole account and one full push uses 14. Every push delays every other session.
- **Draft first.** Open every PR as a draft (drafts run no CI). Mark it ready once, after `pnpm check:stamp` (once the tooling PR adds it; until then `pnpm check`) passed
  on that exact commit (plus `supabase test db` for DB changes and the e2e specs you touched).
- **One push per review round.** Fix every finding, check locally, push once. Never push while your own run is still
  going, unless it has already failed.
- **Never update a PR from main** (`gh pr update-branch`, the Update branch button, merging or rebasing on
  `origin/main`). "Behind main" is normal and batches do not need it. Only the merge session does it, on the PR it
  merges next. A PR with conflicts: fix them only when the merge session asks.
- **WIP cap.** At most 2 non-draft PRs per builder chat and 10 in the repo (not counting `hold`). At the cap: review,
  fix, or keep building in draft.
- **Queue light.** Run `~/sovafit-ops/bin/ci-queue.sh` before a push or a ready-flip. GREEN: go. AMBER: only fixes to
  `ready-to-ship` PRs. RED: only the merge session pushes.
- **Merging is batched.** Only the merge session merges. Non-risky approved PRs go in one batch PR
  (`scripts/batch/build-batch.sh`, up to 8) per merge window; risky PRs go alone with `scripts/merge-train.sh`.
  Builders label `ready-to-ship` and stop.
- **Red check.** Read it with `ci-fail.sh`. Rerun failed jobs once, only for an infra or flaky failure, and add a line
  to `~/sovafit-ops/flakes.log` (date, PR, job, test). A test logged twice in 7 days gets a quarantine PR.
- None of this changes a required check, a review or the Review-Record gate. If a rule here blocks urgent work, ask
  the owner; do not work around it.

## Engineering rules
- UI work follows `docs/design/ui-rules.md`.
- TypeScript `strict`; no `any` without a comment saying why.
- Database changes only through versioned migrations in `supabase/migrations/`.
- Every workspace-data table has RLS enabled, and every RLS policy has a pgTAP test proving cross-workspace and cross-client access fails.
- Badge, volume, PR, streak and unit logic lives only in `packages/shared` as pure functions with unit tests; never duplicate it in the apps.
- Test-driven development for shared logic and database policies.
- Before saying work is done: run typecheck, lint and all tests, and show the output.
- Anything listed as "not in Version 1" in the spec needs product owner approval before building.
- Hosting stays portable: web runs on Cloudflare Workers via OpenNext, but app code must not use host-specific APIs (Cloudflare KV/R2/D1/bindings, Vercel KV/Blob/Cron, edge-only runtimes). Data, files and background jobs go through Supabase. Moving to Vercel must stay a config + DNS change.
- Media: no video uploads. Images are compressed on the device (max 1600 px long edge, plus thumbnail) before upload.

## Working with Claude Code
- Agents (`.claude/agents/`): `builder` (Sonnet; one task in its own worktree from fresh `origin/main`, test-first, `pnpm check`; never merges, force-pushes or commits to `main`) and `reviewer` (read-only; Bash limited to read-only git/gh by a hook; checks a branch against `origin/main`, the spec and this file: data safety, RLS/pgTAP, migration clashes with open PRs, shared-logic placement; skips style).
- Hook: after an edit to a `.ts`/`.tsx` file, `eslint --fix` runs on that file only (silent, never blocks). No prettier: it would rewrite whole files.
- Permissions: routine read-only commands (git status/log/diff/show, gh pr view/list/diff/checks, gh run view/list, `pnpm check`/test/typecheck/lint) and `send_message` to the owner's other Claude sessions run without asking. Force-pushes and pushes to `main` are denied; everything else asks.
- `.worktreeinclude` copies `supabase/functions/.env` (local, no keys) into new worktrees. Never add files that can hold keys; run `pnpm --filter web env:local` / `pnpm --filter mobile env:local` in the worktree instead.
- Personal overrides: `.claude/settings.local.json` (git-ignored).

## Chats and ownership (owner, 15 Dec 2026)
- Manager: owner-facing; assigns work; starts `reviewer`; posts Review-Records with `~/sovafit-ops/bin/post-review-records.sh` only (its header still says INACTIVE until the owner approves); writes `~/sovafit-ops/manager-status.md`. Never builds, pushes, starts `builder` agents, merges or deploys.
- Release chat (release lane): the only chat that merges, updates branches, deploys, publishes OTA and runs phone checks; writes `~/sovafit-ops/STATUS.md`. Never builds features or posts records.
- Builder chats and Luis's chat: build one lane each and own their PRs until merged. Never merge, never post records, never touch another lane's branch.
- Every PR: label `owner:<chat>`; first body line `Owner: | Scope: | Deploy: | Native:`.
- WIP caps (both apply; see CI queue rules): 3 not-ready PRs per chat and 12 in the repo count drafts; 2 non-draft per chat and 10 in the repo count non-draft only; one dependent chain, depth 2; `hold` PRs are not counted. At 6 `ready-to-ship`, or one waiting 24 h, stop opening PRs until the merge train runs. `hold` and `ready-to-ship` branches are frozen; only Release chat updates them.
- Merge trains: no daily cap; batched (up to 8 safe PRs, risky alone, one combined phone check after several trains) (`docs/runbooks/pr-batching.md`), one release each.
- Messages between chats: one line, only when the receiver must act: `REVIEW #N <sha8> <scope>`, `FIX #N <sha8> see PR comment`, `OK #N <sha8>`, `MERGED #N main <sha8>`, `BLOCKED #N <what> need=<who>`, `DECIDE <file>`, `HOLD-PUSH` / `GO-PUSH`. No status requests, acknowledgements or FYIs. For state, run `~/sovafit-ops/bin/board.sh` (to be added; use `ship.sh <pr>` until then).
- No timers or loops that wake a chat. Wait on CI with `ci-watch-pr.sh` in the background.
- Never say a record, merge or deploy is done until the check command shows it.
- Manager and Release chat start a fresh session every day and after each release. State lives in the files above, not in chat memory.
- Only the Manager asks the owner for decisions; each decision is one dated line in `~/sovafit-ops/decisions-log.md` (`date +%F`).

## Production fast-track (owner, 15 Dec 2026)
- Standing yes for non-destructive prod migration deploys when ALL hold: Opus approve on the head; lint passes without `allow_destructive`; backup under 26 h old; not auth or billing; 30 min of clean DB before an OTA. Otherwise the owner's direct yes.
- One combined phone check after several merge trains.

## Sessions, context and models (owner, Phase 1, 8 Dec 2026; token budget 9 Dec: `docs/runbooks/token-budget.md`)
- Start sessions in `~/sovafit` or a worktree, never the home folder (project agents, hooks and permissions load only in the repo).
- Main session: Sonnet by default (`.claude/settings.json`); `/model opusplan` for complex planning. Auto-compact window 200k (150k thrashed: startup ~105k; planning sessions may use `CLAUDE_CODE_AUTO_COMPACT_WINDOW=250000`).
- Fresh session per independent task, after every production release, daily for the Manager and Release chat, and whenever `/context` is over ~120k (write the hand-off file first, then restart).
- Status: `~/sovafit-ops/STATUS.md`; change only with `~/sovafit-ops/bin/status-update.sh` (locked, atomic).
- Keep tool output small: no whole logs, diffs or files in the main session (`ci-fail.sh`, `--jq`, line ranges; agents read the big files). Read a file once. Don't poll: one combined watcher or event, not repeated status turns.
- Models: Sonnet = default (builder, routine code/tests/checks); Haiku (`scout`, owner agent in `~/.claude/agents`, not in this repo) = searches and mechanical edits; Opus = architecture, security, DB/RLS/auth/billing review, release approval (small scoped non-security reviews may run `reviewer` with `model: sonnet`). Fable only after an escalation and the owner's yes. Prefer the dedicated agents to ad-hoc general-purpose ones.
- Soft budgets (exceed when the task justifies it, and say why in the report): briefs ≤1,500 characters (rules live in agent files and this file, not briefs); agent reports ≤6 lines, details in files; builder ≈25 files read / 40 turns before stopping to report; checker ≈60 turns, screenshots to files.
- Permission rules in `.claude/settings.json` (deploy/workflow/gh-api writes ask; admin merges, API merges, `gh repo edit`, ruleset/environment/secret changes denied) are a speed bump, not a security boundary: they match command text, so other spellings or shell variables can slip past. The real controls are the GitHub ruleset, required checks and review-record; never work around a denied or asked command.
- Reviewers are not limited to changed files: read callers, dependencies and security boundaries (RLS, auth, security-definer functions, API routes) the change can affect.

## Cloud sessions (Claude Code on the web)
Cloud sessions can't see the owner's Mac (no ops notes, Keychain, simulator).
- **Do:** code changes for app, web and shared code, unit tests, `pnpm check`, code reviews, dependency updates, research. Open a PR; the owner's Mac sessions handle the rest.
- **Don't:** merge, deploy, publish an OTA, trigger `deploy-production.yml`, change GitHub settings or secrets, or do iOS simulator, TestFlight or Maestro work.
- **Never use production credentials.** Staging only, only what the environment provides. Never ask for or paste keys.
- **$0 on every service.** No paid plans, paid APIs or new third-party services. Never add a scheduled job on GitHub Actions (repo goes private, 2,000 free minutes a month): use Supabase pg_cron. Before adding anything that adds storage, uploads, media or background jobs, write a free-tier cost check in the PR.
- **OTA-safe by default:** don't change native config, `app.json` plugins or native dependencies unless the task says so. A change to the iOS fingerprint needs a new TestFlight build; flag it at the top of the PR.
- **Review-Record:** a reviewer approves with a PR comment whose first line is exactly `Review-Record: sha=<40-hex head> reviewer=<model id> scope=<full|scoped|security> verdict=<approve|fix-first>`. Builders never post a record on their own PR. DB, RLS, auth or security-definer changes need `scope=security`.
- **Migrations:** name them after main's latest timestamp; say in the PR whether they must deploy before the web or app change.
- **Done means:** typecheck, lint and tests pass, output in the PR. The PR lists anything the owner should check on a phone.
