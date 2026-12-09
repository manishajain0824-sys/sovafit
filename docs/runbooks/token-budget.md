# Token budget (Max plan)

Owner rules, short. Nothing here relaxes a safety rule, deny rule, Review-Record or production approval.

## Startup context (chars, as loaded each session)
| Item | Before | After |
|---|---|---|
| CLAUDE.md | 7,718 | 7,287 |
| builder.md + reviewer.md | 5,615 | 5996 |
| STATUS.md injected by SessionStart | ≤4,096 (3.4 KB now) | same, but no longer re-injected after `/compact` |
Tool schemas (~17k tokens floor) and MCP servers dominate startup; see `~/sovafit-ops/context-optimization-report.md`.

## Measured startup tokens (headless `claude -p "reply ok"`, Sonnet, clean checkouts, 9 Dec)
| Config | Input tokens |
|---|---|
| Before (origin/main) | 37,490 (2 runs) |
| After this PR | 37,459 to 39,216 (noise ±1.7k; effectively equal, about -30) |
| After + deny 12 rare built-ins (not applied, owner/Phase 4 decision) | 35,341 (about -2.1k, up to -3.9k in the earlier test) |
Floor with 6 core tools is ~17.7k. CLI runs do not see Desktop-injected MCP servers (artifacts, claude-code-remote, Docs, visualize: estimated 6k to 20k, see the context report), so those are not in this table and were NOT changed (per-session toggle is not available to Claude; Remote Control must keep working).

## Estimated Max-plan saving
This PR: about 0 per-session startup tokens; the STATUS skip on `/compact` saves ~1k per compaction. Real savings come from behaviour: shorter reports, no polling, Sonnet for small reviews and routine work, fewer long sessions (cache reads were ~70% of cost). Largest pending lever: MCP toggles plus rare-tool deny, roughly 8k to 25k tokens per session, each turn re-read from cache.

## Routing
- Sonnet: default session, builder, routine code, tests, phone/web checks.
- Haiku (`scout`): searches, mechanical edits.
- Opus: architecture, security/DB/RLS/auth/billing review, release approval. Small scoped non-security reviews: `reviewer` with `model: sonnet`.
- Fable: only after escalation and the owner's yes. Extra paid usage: only with the owner's yes.

## Limits
- Brief ≤1,500 chars; agent report ≤6 lines, details in files.
- Builder ≈25 files / 40 turns; checker ≈60 turns.
- No polling turns: one combined watcher (`ci-watch.sh`) or an event.
- Fresh session per task and after each release; `/compact` or new session above ~120k.
- Batch PRs into one release.

## Open (needs owner)
Disabling MCP servers (artifacts, Docs, visualize, claude-code-remote ≈ up to 20k tokens) and the rare-tool deny list (Workflow/Cron/Monitor etc.) wait for the Phase 4 orchestration decision. Only `NotebookEdit` is denied now.
