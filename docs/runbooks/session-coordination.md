# Session coordination (parallel Claude sessions)

Goal: several sessions (desktop, cloud, Remote Control) work at once without colliding or rebasing. Same Mac only; Luis or cloud sessions use PR file lists (below) instead of claims.

## Who owns what
- **Release chat (release lane)** is the only merger: it batches, updates branches and merges PRs. Other sessions never merge; caps: 3 not-ready PRs per chat and 12 in the repo (drafts counted), plus 2 non-draft per chat and 10 non-draft in the repo; both apply.
- Each session owns disjoint files, named in its brief. Don't edit `CLAUDE.md`, `.claude/**`, `.github/workflows/**` or `bin/batch-*` unless your brief says so; put the exact line you need in the PR description.
- Releases, migrations and deploys use `~/sovafit-ops/bin/lock.sh` (`migrations`, `release`, `deploy`).

## Claim before you edit
Helper (optional now that each chat owns one lane; use it when two chats may touch the same paths): `~/sovafit-ops/bin/claim.sh` (source and tests: `scripts/sessions/`; copy `claim.sh` and `lock.sh` to `~/sovafit-ops/bin/` after changing them).
```bash
~/sovafit-ops/bin/claim.sh claim docs/runbooks apps/web/app/plan --owner pr-batch --branch feature/x --task "plan screen" --ttl 4h
~/sovafit-ops/bin/claim.sh status            # live and STALE claims
~/sovafit-ops/bin/claim.sh check <path>...   # read-only: claims + open PRs touching these paths
~/sovafit-ops/bin/claim.sh renew <path>... --owner NAME --ttl 2h
~/sovafit-ops/bin/claim.sh release --all --owner NAME   # when your PR is open
```
- A path is a file or directory; a directory covers everything under it. Default TTL 4h; renew if you run longer.
- A claim is also mirrored as a line in `~/sovafit-ops/TASKS.md` and removed on release. TASKS.md edits take the same lock as `status-update.sh` (`~/sovafit-ops/.status.lock`, via macOS `lockf`); where `lockf` is missing they run unlocked.
- `claim` also lists open PRs touching the same files (read-only `gh pr list`). Exit codes: 0 ok, 1 live claim by another session, 3 open-PR overlap, 2 usage.
- Claims are atomic: if 5 sessions claim the same file, one wins.

## On overlap
1. Exit 1 (claim held): don't edit. Pick other work, or message the holder (`SendMessage`) and wait for release.
2. Exit 3 (open PR touches it): ask the PR owner or coordinator. Land that PR first, or split your change to avoid those files. `--allow-pr-overlap` only with the coordinator's OK.
3. STALE claim (TTL passed): `claim` takes it over automatically and says so. Run `claim.sh gc` to tidy. If the old session is still working, message it first.
4. Never edit `~/sovafit-ops/claims.tsv` by hand. If the `claims` lock is stuck: `lock.sh status claims`, then `lock.sh release claims`.

## Worktree and disk hygiene (16 GB Mac)
- One worktree per task, from fresh `origin/main`. Never work in the main checkout or the home folder.
- Check `df -h ~` before heavy jobs (installs, builds, simulators, e2e). **Under 8 GB free: no new heavy jobs**; clean up first.
- After your PR merges or closes, and nothing is uncommitted or unpushed (`git status`, `git log @{u}..`): remove your worktree and build outputs (`.next`, DerivedData, temp app copies, exports, old Maestro runs beyond 5, `~/.npm/_npx`), and release your claims.
- Never delete other sessions' worktrees, open-PR worktrees, `~/sovafit-ops`, Docker, Xcode, keys or simulators (ask first).
- Tests for the helper: `pnpm test:sessions` (part of `pnpm check`).

## Rehearsal and overnight test
- **Concurrency rehearsal** (safe, throwaway ops dir, no GitHub writes): `bash scripts/sessions/rehearse.sh 6 20` runs 6 simulated sessions x 20 rounds: exactly one claim winner per contested path, disjoint paths all win, one `main-merge` holder, stale takeover works, live claims are not taken. Run it after any change to `claim.sh`/`lock.sh`.
- **Overnight test (owner starts it; nothing merges unattended)**:
  1. Before bed: `df -h ~` over 8 GB free; merge coordinator, if present, left DISABLED (dry-run only).
  2. Leave 2-3 PRs open with CI running; do not touch them.
  3. Morning: autotrigger log shows each PR reviewed once at its head, no duplicate Review-Records, no stuck locks (`lock.sh status main-merge`, `claim.sh status`), coordinator dry-run log lists what it would have merged and refused. Pass = all true; anything merged by itself = FAIL and stop.
