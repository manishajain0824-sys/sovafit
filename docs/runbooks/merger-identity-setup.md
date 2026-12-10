# Merger identity and ruleset verification (owner-only setup)

Status: **not done. Unattended merging stays disabled** (no `ENABLED` file, no daemon). Everything below needs the owner's
GitHub login, `sudo`, or both, so agents do not run it. Design: `docs/proposals/merge-automation.md` (c); behaviour of the
script: `docs/runbooks/merge-coordinator.md`. Until this is done, merges go through `scripts/merge-train.sh` in an attended session.

## 0. Ruleset check (do this first, read-only, 2 minutes)
```
R=repos/manishajain0824-sys/sovafit
gh api $R/rulesets/28319153 --jq '{enforcement, bypass_actors, rules: [.rules[] | {type, checks: [.parameters.required_status_checks[]?.context], strict: .parameters.strict_required_status_checks_policy}]}'
```
Expected: `enforcement: active`; `required_status_checks` lists exactly `check`, `db`, `e2e / e2e`, `review-record` with `strict: true`;
`deletion` and `non_fast_forward` rules present. Checked Dec 10: all true. **One thing to decide:** `bypass_actors` currently holds
`RepositoryRole 5` (repository admin, `always`), i.e. you. That is fine for attended merges. It is NOT acceptable for the merger:
the merger App must never be in `bypass_actors`, and must not be an admin. Re-run this command after every ruleset edit and
after installing the App.

## 1. Create the App `sovafit-merger` (GitHub web UI, your login)
Settings -> Developer settings -> GitHub Apps -> New. Name `sovafit-merger`; webhook **off**; "Only on this account".
Repository permissions: Contents **Read & write**, Pull requests **Read & write**, Checks **Read**, Commit statuses **Read**, Metadata **Read**.
Nothing else: no Administration, Workflows, Secrets, Actions, Issues, Environments. Install on this repository only.
Generate one private key; save it only in step 2. Do not reuse `sovafit-reviewer` or its key (a stolen key must not be able to write a record AND merge).

## 2. Separate Mac user and key (sudo)
Follow the same hardening as the review bot (`docs/runbooks/review-bot.md`: separate non-login user, root-owned scripts, MANIFEST):
a new user `sovamerge` (no login shell), key at `/Users/sovamerge/.sovafit/merger.pem` mode 600 owned by `sovamerge`, scripts
installed `root:wheel 755` under `/usr/local/libexec/sovafit-merge/`. The coordinator uses a 1-hour installation token minted
from that key; it never sees your `gh` login. Delete the downloaded `.pem` from Downloads afterwards.

## 3. Verify before anything is enabled (read-only)
1. App is not a bypass actor and not an admin: step 0 output has no App in `bypass_actors`;
   `gh api repos/manishajain0824-sys/sovafit/collaborators/sovafit-merger[bot]/permission --jq .permission` is `write` (not `admin`).
2. A merge attempt without the four checks is refused: `gh api -X PUT repos/manishajain0824-sys/sovafit/pulls/<draft-test-PR>/merge` as the App on a PR with a red or pending check returns 405.
3. Dry run for a week (`docs/runbooks/merge-coordinator.md`, "Activate" step 1): compare `audit.log` with your own merges. Anything it would merge that you would refuse = stop.
4. Kill switches work: `touch .../PAUSE` stops it; the `owner-hold` label keeps a PR out; revoking the App key stops it.

## 4. What stays owner-only even after setup
PRs on risky paths (workflows, `scripts/**`, auth, billing, migrations: `RISKY_RE`) are never merged by the coordinator. Creating
`ENABLED`, switching to `--execute`, installing the daemon and changing the ruleset all need you. Records only count from `sovafit-reviewer`.
