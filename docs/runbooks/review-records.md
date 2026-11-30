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

1. the newest record that covers the head says `verdict=approve`. A record covers the head when its sha is the
   head, or when the PR's own changes are identical at both commits: the same changed files (against `main`),
   each with the same status and the same content. So updating a branch from `main` keeps the record valid when
   `main` did not touch any of the PR's files; otherwise a reviewer must post a new (`scope=scoped`) record;
2. if the PR touches a risky path (`supabase/migrations/`, `.github/`, `supabase/functions/`,
   `apps/web/src/app/security`, or any path containing `auth` or `billing`), some record with `scope=full` or
   `scope=security` and `verdict=approve` names the head or one of its ancestors. A fix round after that can be
   approved with `scope=scoped` on the new head.

Only comments by people with write, maintain or admin permission count (checked with the collaborator permission
API; the repo is public, so anyone can comment). Editing or deleting a record re-runs the check. Anything the check
cannot verify (an API error, a diff over 300 files) fails closed. The workflow runs from `main`
(`pull_request_target` / `issue_comment`), never runs PR code, and has only `pull-requests: read` and
`statuses: write`, with no secrets beyond `GITHUB_TOKEN`.

Fix rounds: reviewer says `fix-first` on `aaa...`; implementer pushes `bbb...`; reviewer checks the fix and posts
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

`scripts/merge-train.sh 101 102 103` merges the PRs in that order. For each one it brings the branch up to date
with `main`, waits for every check on the new head, requires `review-record` to be green, squash-merges exactly
that head (`--match-head-commit`), then waits for CI on `main`'s merge commit to pass before the next. It stops at
the first failure and leaves the rest untouched, and it refuses a PR with no changes or a merge that left no
merge commit. If `review-record` turns red after the update, `main` changed one of the PR's files: get a scoped
re-review record for the new head and run the train again from that PR. Never merge by hand while a train is
running.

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
