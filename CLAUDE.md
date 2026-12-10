# CalTracker

Coaching platform: coaches build and assign workout programs, log in-person sessions, track client progress (InBody), message clients and run a private community. Clients log workouts, earn badges and share them.

- **Design spec (source of truth):** `docs/superpowers/specs/2026-11-03-coaching-app-design.md`
- **Domain:** caltracker.app
- **Product owner** is not a developer: explain decisions in plain language; ask before anything hard to reverse or outward-facing.

## Git and GitHub
- `main` is protected. Never commit or push directly to it; all work goes through a pull request. Never force-push to `main`.
- Branches: `feature/`, `fix/`, `chore/`, `docs/` + short name. Commits: Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`), imperative, one logical change each.
- Only commit, push or open PRs when the product owner asked in the current task.
- PR description: what changed, why, how tested, what the owner should try on their phone.
- Never commit secrets: use `.env.local` (git-ignored), document variables in `.env.example`.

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

## Sessions, context and models (owner, Phase 1, 8 Dec 2026; token budget 9 Dec: `docs/runbooks/token-budget.md`)
- Start sessions in `~/sovafit` or a worktree, never the home folder (project agents, hooks and permissions load only in the repo).
- Main session: Sonnet by default (`.claude/settings.json`); `/model opusplan` for complex planning. Auto-compact window 200k (150k thrashed: startup ~105k; planning sessions may use `CLAUDE_CODE_AUTO_COMPACT_WINDOW=250000`).
- Fresh session per independent task, after every production release, and when `/context` is over ~120k with no task in flight.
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
