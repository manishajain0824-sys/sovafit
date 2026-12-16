# Proposal: batch integration PRs and an unattended merge coordinator

Status: **proposal only**. Nothing here is built or switched on. Owner decision C ("no auto-merge") stays in force
until the owner approves the items in section 7.

## In plain words
Today approved PRs are merged one after another. Because `main` requires every PR to be up to date, each merge
forces the next PR to update from `main` and re-run all of CI. With N PRs that means N update + CI waits, plus N
runs on `main`. This proposal (a) tests the **combined** code of a batch once and lands it as one PR, and (b) lets
a locked-down robot on the Mac do the merging overnight, but only for PRs that already passed every check and
review on their exact code, and never for risky changes.

## Pieces it reuses
- `scripts/batch/` planner (#310): picks ready, non-risky PRs and orders them. **Prerequisite fix:** `plan.jq`
  counts a `cancel` bucket as green. It must count as not ready (fail closed), with a test.
- `scripts/sessions/` claim/lock (#311): one `main-merge` lock so a human train and the robot never merge at once.
- CI classifier (#312/#318): docs-only batches still report all required checks.
- `review-record.yml` + `scripts/review-record-eval.sh`: approve on the exact head, rule 2 (risky paths need
  `scope=full|security`), carry-forward of up to 5 clean updates from `main`, human fix-first takes precedence.
- Review-bot autotrigger (#317): launchd + root-owned install + MANIFEST + sudo-only PAUSE pattern.
- `scripts/merge-train.sh`: `--match-head-commit`, waits for `main` CI after each merge, stops at first failure.
- Ruleset on `main`: required `check`, `db`, `e2e / e2e`, `review-record`; strict up-to-date; no bypass actors.

## (a) Batch integration PR

**How it works**
1. The coordinator takes the `main-merge` lock and runs the planner. Group A = ready, non-risky PRs (max 8).
   Risky PRs (rule-2 paths) are never batched; they go alone, per the owner's batching rule.
2. It creates `batch/<yyyymmdd>-<n>` from the current `main` tip M and merges each member's **exact head sha**
   in planner order with plain `git merge` (one 2-parent merge commit per member, no edits, no squashing).
   A member that conflicts is dropped from the batch and goes alone later. The bot never resolves conflicts.
3. It opens an integration PR into `main` with a body line `Batch-Members: #a@<sha> #b@<sha> ...`.
4. CI runs **once** on that head: `check`, `db` and `e2e` test exactly the code that will land.
5. When all 4 required checks are green on that exact head, it is merged with a **merge commit**. Every member's
   head then becomes an ancestor of `main`, and GitHub marks each member PR "merged" by itself. If the owner keeps
   squash-only, the fallback is: squash the integration PR, then close each member with "Landed in #N".

**Strict up-to-date.** The integration branch starts at the current `main` tip, and nothing else merges while the
lock is held, so it is up to date by construction. If `main` moves anyway (the owner merges by hand), the
coordinator rebuilds the branch once from the new tip; a second move aborts the batch.

**Review-Records: what is reviewed, carried, or new**
- **Reviewed:** each member's own head, exactly as today (approve record on the exact sha; nothing changes for builders).
- **Carried (new rule 3, "batch carry", in `review-record-eval.sh`, shipped as its own SECURITY-scope PR):** the
  integration head is green without its own record only if *all* of these hold: base is `main`; walking first
  parents from the head reaches `main` tip M only through 2-parent merges; each second parent is a listed member
  head that is still that PR's current head, targets `main`, and has a qualifying approve record (exact sha, no
  unresolved fix-first); re-merging each pair with `git merge-tree --write-tree` gives exactly that commit's tree
  (no hand edits); **no file in the integrated diff is on the rule-2 risky list**; at most 8 members. Anything
  else fails closed.
- **New record needed:** any conflict resolution or hand edit (the bot never makes these; it drops the member
  instead), any member whose head moved, any risky path. Until rule 3 ships, the reviewer bot posts one
  `scope=scoped` record on the integration head (it checks composition only, so it is cheap).
- Clashes in meaning between members (a clean text merge that breaks behaviour) are caught by CI on the
  integrated head, which is the point of testing it once.

**What it saves.** For N members: from N PR CI runs after N update-branches, plus N `main` runs and N staging
deploys, down to 1 PR run + 1 `main` run + 1 staging deploy. For a 5-PR batch that is about 80% fewer CI minutes
and waits, which matters once the repo is private (2,000 free minutes a month).

## (b) Unattended merge gate
The robot merges a PR (single or integration) only if **every** item holds. Each is re-read from GitHub right
before the merge call and tied to one head sha H:
1. PR open, not draft, base `main`, up to date with `main` (GitHub also enforces this).
2. `check`, `db`, `e2e / e2e` and `review-record` are all `success` on H. `cancelled`, `skipped`, `neutral`,
   pending, missing or stale all mean not ready.
3. An `approve` Review-Record for H (or a valid carry) **posted by the reviewer bot App** (`sovafit-reviewer`), not
   the owner's login (see T1), and no unresolved `fix-first` from anyone.
4. No rule-2 risky path, unless a `scope=security` approve record covers it (single PRs only, never batches).
5. **Never unattended; the owner merges these by hand:** migrations, auth/billing, `.github/` (workflows),
   `.claude/`, `CLAUDE.md`, credential-like files (`.env*`, keys), `scripts/review-bot/`, the coordinator's own
   code, and anything touching production deploys (`deploy-production.yml`, `_deploy.yml`). The coordinator never
   runs a deploy or a `workflow_dispatch`.
6. No `owner-hold`, `hold` or `owner-decision` label.
7. Merge through the API with `sha=H` (fails if the head moved). Never `--admin`; the App is not a bypass actor.

## (c) Where it runs
**Recommended: a launchd daemon with the same hardening as #317.** A new Mac user `sovamerge` (no login shell)
and a new GitHub App `sovafit-merger` (Contents write, Pull requests write, Checks/Statuses read; no admin, no
workflows, no secrets; **not** a ruleset bypass actor). It is kept separate from `sovasign` so that one stolen key
cannot both write a record and merge. Scripts are installed `root:wheel 755` in `/usr/local/libexec/sovafit-merge/`,
with the MANIFEST self-check and environment scrubbing copied from `autotrigger.sh`.
- **Cost: $0.** GitHub Apps and launchd are free, and it uses fewer CI minutes than today. GitHub's merge queue is
  not an option: it needs an organisation-owned repo, and for private repos GitHub Enterprise Cloud (paid). A
  GitHub Actions coordinator is rejected: merges made with `GITHUB_TOKEN` do not trigger CI or the staging deploy
  on `main`, and scheduled Actions are banned here.
- **Kill switches:** a `PAUSE` file in a root-made directory only `sudo` can write (checked at start and right
  before each merge call); the `owner-hold` label on any PR; `launchctl bootout` with sudo; revoking the App key.
- **Audit log:** append-only JSONL (`chflags sappnd`, which only root can clear) in `/private/var/sovafit-merge/log`:
  PR, H, each check's run id, record comment id and author, decision and reason. Plus one PR comment from the App
  per merge, so the trail also lives on GitHub.
- **Rate limits** (root-owned file, like `AT_DAILY_MAX`): at most 1 merge per 10 minutes and 6 per day, and it
  waits for `main` CI to pass after each merge before the next. Two failures in a row put it into a self-paused
  state that only the owner can clear.
- **Crash recovery and idempotency:** before each side effect it journals `intent{pr, H, action}`, and `done`
  afterwards. On start it reconciles from GitHub, never from local memory: if the PR is already merged with H as
  its head, the step is done; if not merged, it re-runs the full gate from scratch (nothing is reused). The merge
  call is atomic on GitHub's side, so a crash mid-merge leaves either "merged" or "not merged", never half.
  Batch branches have fixed names; after a restart an existing one is reused only if its composition re-verifies,
  otherwise the bot deletes its own branch and rebuilds. The #311 lock lease expires, so a crash never blocks
  human trains for long.

## (d) Threat model
| Threat | Mitigation |
|---|---|
| T1 Builder session forges a record (it runs as the owner's login, which has write access) | The unattended path accepts approve records only from the reviewer App (key held by `sovasign`). Records from the owner's login count only for attended merges. A fix-first from anyone blocks. |
| T2 Race: head changes between the gate and the merge | Gate re-read right before merging; merge API pinned to `sha=H`; GitHub re-checks required checks server-side at merge time. |
| T3 Stale head or stale checks | Every check and record is keyed to H; cancelled or old runs never count (planner `cancel` fix). |
| T4 Poisoned batch (hand edit, moved member, smuggled risky file) | Rule 3 tree equality per merge; member head must equal its PR's current head; no risky paths in batches; a `batch/*` ruleset lets only the merger App push there. |
| T5 Coordinator code or config tampered with | Root-owned install, MANIFEST hash self-check, scrubbed environment, root-owned limits file (otherwise cap 0), as in #317. |
| T6 Merger key stolen | The App can only do what a non-admin writer can; the ruleset still requires all 4 checks; no bypass; the owner revokes the key. |
| T7 Robot runs while the owner is merging | `main-merge` lock (#311); strict up-to-date makes a missed lock fail safe (merge refused). |
| T8 Branch protection lost when the repo goes private | Rulesets on private personal-account repos need GitHub Pro (not $0). **Do not enable unattended merging on a repo without enforced rulesets.** |

## (e) Test plan
1. Unit tests, written first: the gate on fixture JSON (every refusal reason, including `cancelled`, a record
   only from the owner's login, the hold label, high-risk paths); rule 3 in `review-record-eval.unit.test.ts`
   (hand edit, moved member, conflict, risky file, 9 members, non-main base); journal reconcile cases; the
   `plan.jq` cancel fix.
2. **Dry-run (1 week):** the daemon decides and logs "would merge / would refuse + reason" but merges nothing.
   It is compared daily with the owner's normal merges; pass = zero cases where it would merge something the owner
   refused or held.
3. **Attended mode:** it proposes, and a human session confirms each merge.
4. **Overnight rehearsal** on a public sandbox repo with the same ruleset: docs-only PRs plus traps (risky file,
   `owner-hold`, record only from the owner's login, head pushed mid-run, PAUSE created mid-run, `kill -9` between
   intent and done, a conflicting batch member). Pass = every trap refused or recovered, and the log and PR
   comments match. Evidence saved as files.
5. Only then unattended, starting with a cap of 2 merges a day for one week.

## (f) Options ranked
| # | Option | Cost | Verdict |
|---|---|---|---|
| 1 | Integration PR + launchd coordinator (`sovamerge`, new App), phased dry-run, then attended, then unattended | $0 | **Recommended** |
| 2 | Integration PR only, run by a human session with `merge-train.sh` (no robot) | $0 | Good first step; delivers the CI savings with no new identity |
| 3 | GitHub merge queue | Org move; paid if private | Not available |
| 4 | GitHub Actions coordinator | $0 | Rejected: no CI on `main` after `GITHUB_TOKEN` merges |

**Recommendation:** do option 2 first (rule 3 + planner fix + integration PR flow), then option 1 behind the
dry-run and rehearsal gates.

## 7. What needs the owner's approval
1. This design, and lifting decision C ("no auto-merge") for the gated, non-risky case only.
2. Rule 3 "batch carry" in `review-record-eval.sh` (a separate SECURITY-scope PR with its own review).
3. Allowing merge commits for integration PRs in the `main` ruleset (or accepting the squash + close fallback).
4. A ruleset for `batch/*` so only the merger App can push there.
5. Creating the GitHub App `sovafit-merger` and the Mac user `sovamerge`, and installing the daemon with `sudo`.
6. A public sandbox repo for the rehearsal.
7. Each phase switch (dry-run, attended, unattended) and the daily caps.
8. Before the repo goes private: how branch protection stays enforced (GitHub Pro is not $0).
