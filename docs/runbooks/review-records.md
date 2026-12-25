# Review records and the merge train

Two rules for getting a pull request into `main`: every PR carries a written review record for the exact version
that is merged, and PRs are merged one at a time, each tested on top of the one before.

## Review records

A reviewer agent ends each review with one line, posted as a PR comment from an account with write access:

```
Review-Record: sha=<40-hex head sha> reviewer=<model> scope=<full|scoped|security> verdict=<approve|fix-first>
```

- `sha`: the full head commit reviewed (`gh pr view <n> --json headRefOid --jq .headRefOid`).
- `reviewer`: the model, e.g. `claude-opus-5-5` or `fable`. No spaces.
- `scope`: `full` (the whole PR), `scoped` (only a fix round's changes) or `security` (a security review).
- `verdict`: `approve` or `fix-first`.

Post it with `gh pr comment <n> --body "Review-Record: sha=... reviewer=... scope=... verdict=..."`. The line must
start the comment line exactly as above; anything else in the comment is ignored.

`.github/workflows/review-record.yml` sets the commit status **`review-record`** on the PR head. It is green when:

1. the newest record for the **exact head sha** says `verdict=approve`. Any new commit needs a new record (a
   `scope=scoped` review of what changed is enough), with one exception: a **clean update from `main` carries the
   approval forward** (see below);
2. if the PR touches a risky path (`supabase/migrations/`, `.github/`, `supabase/functions/`,
   `apps/web/src/app/security`, `scripts/`, `.claude/`, `CLAUDE.md`, `SECURITY.md`, `docs/security-model.md`, any `middleware.ts`, a package lockfile,
   or any path containing `auth` or `billing`), some record with `scope=full` or
   `scope=security` and `verdict=approve` names the head or one of its ancestors that is a PR-only commit (not on `main`) and already touched every risky
   path the head touches. A fix round after that can be approved with `scope=scoped` on the new head. A bot approve
   never overrides an unresolved human `fix-first`: only a later human approve does.

To see whether a PR needs a `scope=full` or `scope=security` record, and which files make it risky, run `bash scripts/review-needs-full.sh <pr>` (read-only; uses the same path list as the check).

### Carry-forward after an update from `main`

When the head has no record of its own, the check looks at it as an update and carries its first parent's approval
when **all** of these hold (`scripts/review-record-eval.sh`, tested by `scripts/review-record-eval.unit.test.ts`):

- the head is a merge commit with exactly two parents, and the newest record on the **first parent** (the old
  head) says `verdict=approve`;
- the PR targets `main`, and the **second parent** is on `main` (an ancestor of its current tip);
- re-merging the two parents (`git merge-tree --write-tree`, with `.gitattributes` ignored) gives **exactly** the
  head's tree: no conflict resolution, no hand edits;
- the head's risky paths are a subset of the ones the approved head already touched.

It walks back up to five updates in a row. A record on any commit on the way decides (a `fix-first` is not
skipped over), and the risky-path rule (2) still applies. Anything else fails closed and needs a new record, as
before. The status then reads "Carried over N clean update(s) from main: approve by ...".

A clean textual merge can still clash in meaning with what `main` gained (say, a renamed function the PR still
calls). The check does not catch that; CI on the updated head does, and the train waits for it before merging.

**Base must be `main`.** Every rule is checked against `main`, never against the PR's own base branch, which the
author can change. A PR into any other branch (a stacked PR) gets `review-record` failure until it is retargeted to
`main`. Changing the base re-runs the check (`pull_request` `edited`, base changes only, via `review-record-trigger.yml`).

A head with no record yet (and no fix-first on file for the PR) gets `review-record` **pending** ("Waiting for a Review-Record"),
not failure. Pending still blocks the merge train (it needs `success`) and is left out of its check wait. A fix-first, a refused
batch or a bad record, and anything that cannot be verified, stay `failure`.

Only comments by people with write, maintain or admin permission count (checked with the collaborator permission
API; the repo is public, so anyone can comment). Editing or deleting a record re-runs the check. Anything the check
cannot verify (an API or fetch error) fails closed. Runs for a PR queue and are never cancelled. The workflow runs
from `main` (`workflow_run` after `review-record-trigger.yml`, or `issue_comment`) and checks out only `main`'s
copy of the script. (It used `pull_request_target` until GitHub began blocking that event on public repositories by
default on 2 Dec 2026; `review-record-trigger.yml` now receives the PR events and has no token rights at all.) It never
checks out or runs PR code: the PR's commits are fetched as git objects and only read (`merge-base`, `diff`,
`merge-tree --write-tree`, which writes trees to the object store, never the working tree). It has only
`contents: read`, `pull-requests: read` and `statuses: write`, with no secrets beyond `GITHUB_TOKEN`, which is
not stored in the checkout.

Fix rounds: reviewer says `fix-first` on `aaa...`; builder pushes `bbb...`; reviewer checks the fix and posts
`sha=bbb... scope=scoped verdict=approve`. The check turns green.

### Making it required (owner decision, not done yet)

Settings -> Rules -> Rulesets -> **Protect main** -> "Require status checks to pass" -> Add checks ->
`review-record`. Or by API (adds it next to `check`, `db`, `e2e / e2e`):

```
R=repos/manishajain0824-sys/sovafit/rulesets/28319153
gh api $R --jq '{name, target, enforcement, conditions, bypass_actors, rules: [.rules[]
  | if .type == "required_status_checks"
    then .parameters.required_status_checks += [{context: "review-record"}] else . end]}' > ruleset.json
gh api -X PUT $R --input ruleset.json
```

## Merge train

`scripts/merge-train.sh 101 102 103` merges the PRs in that order. If a PR is behind `main`, it updates the
branch and waits for `review-record` on the new head. A clean update carries the approval forward (above), so the
train **continues**. If it does not carry (a conflict, a hand edit, a new risky path), the train **stops**: the
new head needs a scoped re-review record (the reviewer checks what the update brought in, including any conflict
resolution), then run the train again from that PR (the script prints the command). For each PR it then waits for every check on the head, requires `review-record` to be green,
squash-merges exactly that head (`--match-head-commit`), then waits for CI on `main`'s merge commit to pass before
the next. It stops at the first failure and leaves the rest untouched, and it refuses a PR with no changes or a
merge that left no (or an empty) merge commit. Never merge by hand while a train is running.

CI never cancels runs on `main` (each merge commit has its own concurrency group), so every merge is tested and
Deploy staging is never silently skipped. PR runs still cancel the previous run for the same PR.

### "Require branches to be up to date" (owner decision, not done yet)

`main` is protected by ruleset 28319153, not classic branch protection, so
`PATCH .../branches/main/protection/required_status_checks` does not exist here (404). The setting is:

Settings -> Rules -> Rulesets -> **Protect main** -> "Require status checks to pass" -> tick **Require branches
to be up to date before merging**. By API: the same two commands as above with
`.parameters.strict_required_status_checks_policy = true` in place of the `+= [...]` part.

GitHub's merge queue would do this automatically but is only for organisation-owned repos; this repo is on a
personal account.

## Batch carry (rule 3, script only)
`review-record-eval.sh` takes an optional 4th argument, a members file (`<member-sha> <member-pr-base> <member-pr-current-head>` per line). When the head has no record of its own, it is green only if it is an unedited `--no-ff` batch on main's tip (max 8 members), every second parent is a listed, current, main-targeting member with an approve record on its exact sha and no unresolved human fix-first on any sha (a human approve on another sha clears nothing), each merge re-merges to the same tree, and no risky path is touched. Anything else fails closed. The workflow does not pass a members file yet, so nothing changes until a separate PR wires it (needs owner approval).
