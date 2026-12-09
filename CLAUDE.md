# CalTracker

Coaching platform: coaches build and assign workout programs, log in-person sessions, track client progress (InBody), message clients and run a private community. Clients log workouts, earn badges and share them.

- **Design spec (source of truth):** `docs/superpowers/specs/2026-11-03-coaching-app-design.md`
- **Domain:** caltracker.app
- **Product owner** is not a developer: explain decisions in plain language, and ask before anything hard to reverse or outward-facing.

## Git and GitHub
- `main` is protected. Never commit or push directly to `main`; all work goes through a pull request.
- Branch names: `feature/<short-name>`, `fix/<short-name>`, `chore/<short-name>`, `docs/<short-name>`.
- Commit messages: Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`), imperative mood, one logical change per commit.
- Only commit, push or open PRs when the product owner has asked for it in the current task.
- PR description: what changed, why, how it was tested, and anything the product owner should try on their phone.
- Never force-push to `main`. Never commit secrets: use `.env.local` (git-ignored) and document variables in `.env.example`.

## Engineering rules
- UI work follows `docs/design/ui-rules.md`.
- TypeScript `strict`; no `any` without a comment explaining why.
- Database changes only through versioned migrations in `supabase/migrations/`.
- Every table holding workspace data has RLS enabled, and every RLS policy has a pgTAP test proving cross-workspace and cross-client access fails.
- Badge, volume, PR, streak and unit logic lives only in `packages/shared` as pure functions with unit tests. Don't duplicate it in the apps.
- Test-driven development for shared logic and database policies.
- Before saying work is done: run typecheck, lint and all tests, and show the output.
- Scope discipline: anything listed as "not in Version 1" in the spec needs product owner approval before building.
- Hosting stays portable: the web app runs on Cloudflare Workers via OpenNext, but app code must not use host-specific APIs (Cloudflare KV/R2/D1/bindings, Vercel KV/Blob/Cron, edge-only runtimes). Data, files and background jobs go through Supabase. Moving to Vercel must stay a config + DNS change.
- Media: no video uploads. Images are compressed on the device (max 1600 px long edge, plus thumbnail) before upload.

## Working with Claude Code
- `.claude/agents/reviewer.md`: read-only reviewer (its Bash is limited to read-only git/gh by a hook). Checks a branch against `origin/main`, the spec and this file: data safety, RLS/pgTAP, migrations clashing with other open PRs, shared-logic placement. Skips style.
- `.claude/agents/builder.md` (Sonnet; replaces `implementer`, one project builder instead of two): does one task in its own worktree from fresh `origin/main`, test-first, runs `pnpm check`; never merges, force-pushes or commits to `main`.
- Hook (`.claude/settings.json`): after Claude edits a `.ts`/`.tsx` file, `eslint --fix` runs on that file only. Silent and never blocks. No prettier: most files aren't prettier-formatted, so it would rewrite whole files.
- Permissions: routine read-only commands (git status/log/diff/show, gh pr view/list/diff/checks, gh run view/list, `pnpm check`/test/typecheck/lint) run without asking, and so does sending a message to another of the owner's Claude sessions (`send_message`; the owner's main session coordinates cloud sessions). Force-pushes and pushes to `main` are denied. Everything else still asks.
- `.worktreeinclude` copies `supabase/functions/.env` (local, no keys) into new worktrees. Never add files that can hold keys; run `pnpm --filter web env:local` / `pnpm --filter mobile env:local` in the worktree instead.
- Personal overrides go in `.claude/settings.local.json` (git-ignored).

## Sessions, context and models (owner, Phase 1, 8 Dec 2026)
- Start Sovafit sessions in `~/sovafit` or a worktree, never in the home folder (project agents, hooks and permissions only load in the repo).
- Main session: Sonnet by default (`model` in `.claude/settings.json`); switch to `/model opusplan` for complex planning. Auto-compact window 200k (150k thrashed: startup ~105k; planning sessions may launch with `CLAUDE_CODE_AUTO_COMPACT_WINDOW=250000`) (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`).
- Start a fresh session per independent task, after every production release, and when `/context` is over ~120k with no task in flight.
- Status lives in `~/sovafit-ops/STATUS.md`; change it only with `~/sovafit-ops/bin/status-update.sh` (locked, atomic).
- Keep tool output small: no whole logs, diffs or files in the main session (use `ci-fail.sh`, `--jq`, line ranges; agents read the big files). Read a file once.
- Agent models: builder Sonnet (small scoped reviews may use a reviewer run with `model: sonnet`; medium/complex/security stay Opus), reviewer Opus, discovery Haiku, architecture/security/high-risk release approval Opus. Fable only after an escalation and the owner's yes. Prefer the dedicated agents to ad-hoc general-purpose ones.
- Soft budgets (exceed them when the task justifies it, and say why in the report): briefs ≤1,500 characters (rules live in agent files and this file, not in briefs); builder ≈25 files read / 40 turns before stopping to report; checker ≈60 turns, screenshots to files.
- Permission rules in `.claude/settings.json` (deploy/workflow/gh-api writes ask; admin merges, API merges, `gh repo edit`, ruleset/environment/secret changes denied) are a speed bump, not a security boundary: they match command text, so other spellings or shell variables can slip past. The real controls are the GitHub ruleset, required checks and review-record; never try to work around a denied or asked command.
- Reviewers are not limited to changed files: read the callers, dependencies and security boundaries (RLS, auth, security-definer functions, API routes) the change can affect.

## Cloud sessions (Claude Code on the web)
Cloud sessions can't see the owner's Mac (no ops notes, no Keychain, no simulator). These rules stand in for them.
- **Do:** code changes for app, web and shared code, unit tests, `pnpm check`, code reviews, dependency updates and research. Open a PR; the owner's Mac sessions handle the rest.
- **Don't:** merge, deploy, publish an OTA, trigger `deploy-production.yml`, change GitHub settings or secrets, or run iOS simulator, TestFlight or Maestro work (that needs the Mac).
- **Never use production credentials.** Staging only, and only what the environment already provides. Never ask for or paste keys.
- **$0 on every service.** Don't add paid plans, paid APIs or new third-party services. Never add a scheduled job on GitHub Actions; the repo goes private, with 2,000 free minutes a month, so use Supabase pg_cron instead. Before adding anything that adds storage, uploads, media or background jobs, write a free-tier cost check in the PR.
- **OTA-safe by default:** don't change native config, `app.json` plugins or native dependencies unless the task says so. A change to the iOS fingerprint needs a new TestFlight build; flag it at the top of the PR.
- **Review-Record:** a reviewer approves with a PR comment whose first line is exactly `Review-Record: sha=<40-hex head> reviewer=<model id> scope=<full|scoped|security> verdict=<approve|fix-first>`. Builders never post a record on their own PR. DB, RLS, auth or security-definer changes need `scope=security`.
- **Migrations:** name them after main's latest timestamp, and say in the PR whether they must deploy before the web or app change.
- **Done means:** typecheck, lint and tests pass, with the output in the PR. The PR lists anything the owner should check on a phone.
