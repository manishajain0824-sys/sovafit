# CI selection replay (feature-level test selection)

Replay of the last 60 merged PRs (#215 to #321, merged Dec 6 to Dec 9 2026) through `scripts/ci/classify-changes.sh`, PR mode.
File lists come from `gh api repos/{owner}/{repo}/pulls/<n>/files` (read-only, renames counted with both paths); the
table is produced by `scripts/ci/replay-selection.sh`. "Old" is the classifier on `main` before this change (#318),
re-run on the same files, not what CI actually ran on that day.

## Summary

| | PRs | Share |
|---|---|---|
| Skip all e2e and db (docs, tooling, mobile only: unchanged by this PR) | 17 | 28% |
| Skip the admin e2e only (web-only change; new) | 8 | 13% |
| Skip the web shards only (admin-only change; new) | 0 | 0% |
| Skip db: before / after | 26 / 25 | 43% / 42% |
| Run everything | 34 | 57% |

- One PR got stricter: #251 (web, `apps/web/src/lib/**` plus server actions) skipped db before and now runs the full
  suite, because `lib/**` is a sensitive path under the new rules. The other 59 are the same or cheaper.
- Coverage check (independent of the classifier): no PR had a skipped suite whose input changed. The check flags a skipped
  web shard / admin / visual / db run when the PR touched that app, `packages/**`, `supabase/**`, workflows, lockfile or
  root config (or, for db, `packages/shared`, `supabase/**`, `scripts/ci|check|sync`). Flag column below: all `ok`.
- Honest read: the realistic saving is small. Mobile, docs and tooling skips already existed; the new selection only
  trims the admin e2e job (1 of 10 e2e runners) from web-only PRs. Web UI changes still run the web shards and visual
  on purpose, because those are the tests of that UI. Most batch PRs (#283, #288, #293) touch everything.

## Caveats

- Batch PRs (#283, #288, #293) list their real file count (the `gh pr list` view caps at 100).
- Symlink and file-mode changes are not in the API file lists; the workflow adds the `:non-regular-change` marker for those
  (everything runs), so they cannot be replayed here.
- #321 and #318 are in the list: they touch `scripts/ci/**` or `.github/**`, so they run everything.

## Table

| PR | Title | Files | web | admin | visual | db | Old e2e/db | Flag |
|---|---|---|---|---|---|---|---|---|
| #321 | chore: delivery metrics report (PR turnaround, CI duration,  | 14 | true | true | true | true | e2e=true db=true | ok |
| #318 | chore(ci): tooling-only PRs skip the app suite | 4 | true | true | true | true | e2e=true db=true | ok |
| #317 | feat(review-bot): autotrigger poller (SECURITY SCOPE) | 8 | false | false | false | false | e2e=false db=false | ok |
| #316 | fix(review-record): scope full records to PR-only ancestors, | 6 | true | true | true | true | e2e=true db=true | ok |
| #315 | feat(review-bot): Stage 1 gate, bot OR writers (SECURITY SCO | 2 | true | true | true | true | e2e=true db=true | ok |
| #314 | fix(review-bot): PR comment needs Pull requests write (SECUR | 3 | false | false | false | false | e2e=false db=false | ok |
| #312 | chore(ci): one tested change classifier, skip draft pushes a | 7 | true | true | true | true | e2e=true db=true | ok |
| #311 | chore: session claim helper + coordination runbook | 5 | true | true | true | true | e2e=true db=true | ok |
| #310 | chore: dry-run batch-plan helper + PR batching runbook | 6 | true | true | true | true | e2e=true db=true | ok |
| #309 | chore: token budget for Max plan (startup context, routing,  | 6 | false | false | false | false | e2e=false db=false | ok |
| #308 | fix(review-bot): reviewer auth via setup-token subscription  | 5 | false | false | false | false | e2e=false db=false | ok |
| #307 | docs(review-bot): fail-closed install checklist and boundary | 1 | false | false | false | false | e2e=false db=false | ok |
| #306 | feat(review-bot): Stage 0 reviewer-bot wrapper + mock tests  | 12 | true | true | true | true | e2e=true db=true | ok |
| #305 | chore(e2e): per-test clients in logs.spec and re-weighted sh | 2 | true | true | true | true | e2e=true db=true | ok |
| #304 | test(e2e): give Saved and Post comment waits 30 s (shard 5 f | 1 | true | false | true | false | e2e=true db=false | ok |
| #303 | chore: consolidate implementer into builder agent | 5 | false | false | false | false | e2e=false db=false | ok |
| #302 | chore: Phase 2A CI (config-only skip, weighted e2e shards, q | 5 | true | true | true | true | e2e=true db=true | ok |
| #301 | chore: raise auto-compact window to 200k | 2 | false | false | false | false | e2e=false db=false | ok |
| #300 | chore: Claude Code operating model phase 1 (Sovafit-scoped s | 5 | false | false | false | false | e2e=false db=false | ok |
| #294 | feat: workout swap (coach alternates + swap switch for all c | 34 | true | true | true | true | e2e=true db=true | ok |
| #293 | batch 3: #284 #281 #282 #286 #289 #292 #291 #290 | 148 | true | true | true | true | e2e=true db=true | ok |
| #288 | batch: Dec 8 backlog part 2 | 145 | true | true | true | true | e2e=true db=true | ok |
| #283 | batch: Dec 8 backlog (16 approved PRs) | 201 | true | true | true | true | e2e=true db=true | ok |
| #261 | fix(mobile): blank Strength chart after an in-app Light to D | 2 | false | false | false | false | e2e=false db=false | ok |
| #258 | docs(web): privacy page lists the Apple Health readings the  | 2 | true | false | true | false | e2e=true db=false | ok |
| #257 | fix: billing must-fix items before enforcement (invite email | 11 | true | true | true | true | e2e=true db=true | ok |
| #256 | chore(android): manual workflow for a signed Play release bu | 5 | true | true | true | true | e2e=true db=true | ok |
| #253 | chore: ops cleanup batch (Dec 7) | 5 | true | true | true | true | e2e=true db=true | ok |
| #252 | feat(mobile): more Apple Health readings | 21 | true | true | true | true | e2e=true db=true | ok |
| #251 | feat(web): keep unsaved workout edits and say why a save is  | 11 | true | true | true | true | e2e=true db=false | ok |
| #250 | ci: quarantine known-flaky e2e tests | 3 | true | true | true | true | e2e=true db=true | ok |
| #249 | chore: polish batch (Dec 7 nits) | 6 | false | false | false | false | e2e=false db=false | ok |
| #248 | feat(web): coach charts scrub with the pointer and span the  | 8 | true | false | true | false | e2e=true db=false | ok |
| #247 | fix(web): calendar item menu escapes a grid row too short fo | 4 | true | false | true | false | e2e=true db=false | ok |
| #246 | feat(mobile): shared chart: window x-axis, press-and-hold sc | 12 | true | true | true | true | e2e=true db=true | ok |
| #245 | ci: skip the web e2e suite on PRs that change only the mobil | 1 | true | true | true | true | e2e=true db=true | ok |
| #244 | fix(mobile): Strength chart no longer blinks when the time r | 2 | false | false | false | false | e2e=false db=false | ok |
| #243 | chore(deps): Bump the actions group across 1 directory with  | 1 | true | true | true | true | e2e=true db=true | ok |
| #242 | fix(db): substitutes accept a normal 'to failure' set (a pro | 8 | true | true | true | true | e2e=true db=true | ok |
| #241 | test(e2e): more time for three slow session specs | 3 | true | false | true | false | e2e=true db=false | ok |
| #239 | fix(mobile): restore the live iOS native fingerprint so OTA  | 6 | true | true | true | true | e2e=true db=true | ok |
| #238 | batch: Dec 6 follow-up (#41 #101 #235 #86 #236 #237) | 38 | true | true | true | true | e2e=true db=true | ok |
| #234 | fix: stack parser ignores frame-like text inside error messa | 2 | true | true | true | true | e2e=true db=true | ok |
| #233 | fix: error fingerprints never hash the message (no user text | 4 | true | true | true | true | e2e=true db=true | ok |
| #232 | fix(web): coach inbox shows messages that arrive while it jo | 2 | true | false | true | false | e2e=true db=false | ok |
| #231 | fix(mobile): disabled buttons readable, clearly inactive, wi | 3 | false | false | false | false | e2e=false db=false | ok |
| #230 | fix(mobile): iPad set table uses the docked keyboard, not th | 6 | false | false | false | false | e2e=false db=false | ok |
| #229 | fix(web): hide the InBody printout upload on the coach scan  | 6 | true | false | true | false | e2e=true db=false | ok |
| #228 | fix(mobile): honest find-today funnel + name Community clien | 15 | true | true | true | true | e2e=true db=true | ok |
| #227 | chore: let Claude message the owner's other sessions without | 2 | false | false | false | false | e2e=false db=false | ok |
| #225 | docs(ci): e2e.yml header matches the docs-only pass | 1 | true | true | true | true | e2e=true db=true | ok |
| #223 | ci: docs-only PRs report the required e2e / e2e check | 3 | true | true | true | true | e2e=true db=true | ok |
| #222 | chore(deps): clear Dependabot alerts via scoped overrides | 2 | true | true | true | true | e2e=true db=true | ok |
| #221 | docs: rules for Claude Code cloud sessions | 1 | false | false | false | false | e2e=false db=false | ok |
| #220 | fix(web): a tapped exercise in the Exercises list opens on i | 5 | true | false | true | false | e2e=true db=false | ok |
| #219 | fix: sticker card for workout posts shared from the reveal | 10 | true | true | true | true | e2e=true db=true | ok |
| #218 | fix: Mark all ticks an added bodyweight (+LB) exercise | 3 | false | false | false | false | e2e=false db=false | ok |
| #217 | Remove suggested quick-reply chips from client chat | 5 | false | false | false | false | e2e=false db=false | ok |
| #216 | feat: client can ask the coach to hand a workout back | 22 | true | true | true | true | e2e=true db=true | ok |
| #215 | feat: client InBody scan form, InBody-only fields, coach Fie | 42 | true | true | true | true | e2e=true db=true | ok |
