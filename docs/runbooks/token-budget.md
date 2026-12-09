# Token budget (Max plan)

Owner rules, short. Nothing here relaxes a safety rule, deny rule, Review-Record or production approval.

## Startup context (chars, as loaded each session)
| Item | Before | After |
|---|---|---|
| CLAUDE.md | 7,718 | see PR |
| builder.md + reviewer.md | 5,615 | see PR |
| STATUS.md injected by SessionStart | ≤4,096 (3.4 KB now) | same, but no longer re-injected after `/compact` |
Tool schemas (~17k tokens floor) and MCP servers dominate startup; see `~/sovafit-ops/context-optimization-report.md`.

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
