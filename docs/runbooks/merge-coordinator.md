# Merge coordinator (unattended, OFF by default)

**Parked.** `MERGE_RECORD_AUTHORS=sovafit-reviewer` below refers to the removed bot account; do not enable this coordinator as written. Release chat is the only merger.

Implements `docs/proposals/merge-automation.md` (b). Script: `scripts/merge/coordinator.sh`. Tests: `pnpm test:merge`.
No launchd job, no GitHub Actions, no new App is installed by this change: it is a script a human session or a
later, separately reviewed launchd job runs.

## What it does
Reads open PRs on `main` and merges one only if, re-read right before the call: open, not draft, base `main`, up to
date (`CLEAN`), the four required checks (`check`, `db`, `e2e / e2e`, `review-record`) all green on the head, an
`approve` Review-Record for exactly that head, no later `fix-first`, no `hold`/`owner-hold`/`owner-decision` label,
and no risky path (`RISKY_RE` of `review-record-eval.sh` plus the `|^"` quoting rule, plus env/key files, deploy
workflows, `scripts/merge/`, `scripts/review-bot/`). Risky PRs are always left for the owner. The merge is
`gh pr merge N --squash --match-head-commit <sha>`; never `--admin`, never `--auto`. One merge at a time under the
`main-merge` lock (exit 3 if held), at most `--max N` (default 1, up to 3) per run. Only approves from the reviewer bot
(`MERGE_RECORD_AUTHORS`, default `sovafit-reviewer`) count. A human fix-first on any sha blocks until a later human approve
on that same sha; any fix-first after the last approve blocks. File lists come from the read-only pulls/N/files API, so a
rename counts as risky if its old or new path is risky.

## State (default `~/sovafit-ops/merge-coordinator/`, override `MERGE_COORD_DIR`)
- `ENABLED`: the owner's switch. Absent = the script prints "disabled" and does nothing (no gh call, no log).
- `PAUSE`: kill switch. Checked at start and before each merge.
- `audit.log`: one line per decision: time, mode, PR, sha, `merged|would-merge|refuse|skip|failed`, reason.

## Activate (owner only; agents never create these files)
1. Dry run first, for a week: `touch ~/sovafit-ops/merge-coordinator/ENABLED`, then run
   `bash scripts/merge/coordinator.sh`. It only prints and logs `would-merge`. Compare `audit.log` with your own merges.
2. Only if it never would merge something you would refuse: run with `--execute`.
3. Start with the default of 1 merge per run, run by hand.

## Merge session and the CI queue guard
`.claude/hooks/ci-queue-guard.sh` (PreToolUse on Bash) blocks `gh pr update-branch`, unstamped pushes and pushes into a
busy CI queue. The merge session is the one chat allowed to update branches from `main`, so it starts Claude Code
with the guard off: `SOVAFIT_MERGE_SESSION=1 claude` (launch time only). Setting it inside a command
(`SOVAFIT_MERGE_SESSION=1 git push`) does nothing: the hook runs before the command, with the session's environment.
Builder chats never launch with it. The guard is a speed bump; the ruleset and required checks still apply.

## Roll back / stop
- Stop everything now: `touch ~/sovafit-ops/merge-coordinator/PAUSE` (resume: delete it).
- It also pauses itself: if `gh pr merge`, `gh pr list` or reading a PR fails unexpectedly (not a normal refusal), an `--execute` run writes `PAUSE` (time and reason), logs a `paused` line in `audit.log` and exits 2. Dry runs never pause. Resume: read `audit.log`, fix the cause, then delete `PAUSE`.
- Turn off: `rm ~/sovafit-ops/merge-coordinator/ENABLED`.
- A PR it merged wrongly: revert it with a normal PR; the merge is a single squash commit.
- Put the `owner-hold` label on any PR to keep it out.

## Before real unattended use (from the proposal)
Repo rulesets must enforce the four checks and up-to-date branches; run as a separate identity (`sovafit-merger`,
not a ruleset bypass actor). Do not enable on a repo without enforced rulesets.
