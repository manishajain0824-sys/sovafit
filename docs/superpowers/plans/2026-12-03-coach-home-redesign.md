# Coach Home redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customisable coach Home (8 sections, Edit mode, collapse, period stats, Upcoming workouts + Schedule page) behind an internal-accounts gate.

**Architecture:** One new per-coach prefs table + one stats RPC (DB), browser-side loaders in apps/web/src/lib (shell pages read with the coach token), a new Home view composed from section components, switched on by `homeV2On()` in the Home shell.

**Tech Stack:** Supabase Postgres (RLS, pgTAP), Next.js shell pages on Cloudflare Workers (free plan), Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-03-coach-home-redesign-design.md

## Global Constraints

- $0: no paid tiers; shell pages only (no Worker CPU for data).
- Security definer functions: `set search_path = ''`, every name qualified, explicit `is_coach_of` check; tables: RLS + `coach_two_step` restrictive policy.
- No real people's names in code, tests or commits (seed names: Coach Luca, Cora Lane, Maya Reyes, Leo Park).
- Gate off = today's Home byte-for-byte; `HOME_V2_EVERYONE = false`.
- PRs ≤ ~400 lines where possible; stacked; never merged by the builder.
- Docker is down locally: pgTAP and e2e run in CI only.

## Review Focus

1. A coach with clients in two workspaces: stats and prefs never mix workspaces (pgTAP: other-coach / other-workspace isolation).
2. An unvouched coach session (no two-step) gets nothing: prefs read empty, writes and the RPC refused (pgTAP).
3. Saved prefs with an unknown or missing section key (a later release adds one): Home still shows every section once (unit test `resolveLayout`).
4. Custom range reversed or longer than 366 days: refused by the RPC and blocked in the picker (pgTAP + unit).
5. Keyboard-only reorder in Edit mode moves the section and is saved (e2e).

---

### Task 1 (PR 1): DB — prefs table, stats RPC, indexes, pgTAP

**Files:** Create `supabase/migrations/20261203500000_coach_home.sql`, `supabase/tests/coach_home.test.sql`; Modify `packages/shared/src/database.types.ts`.

**Interfaces — Produces:** table `coach_home_prefs`; `save_coach_home_prefs(p_workspace uuid, p_order text[], p_hidden text[], p_collapsed text[], p_period text, p_from date, p_to date) returns void`; `coach_home_overview(p_workspace uuid, p_from date, p_to date, p_tz text) returns table(active_clients int, paused_clients int, due_workouts int, done_workouts int, forms_sent int, forms_returned int, new_prs int)`.

- [ ] Write pgTAP: privileges, own row round-trip, staff/other-workspace/client/anon isolation, unvouched coach (prefs invisible, save + RPC 42501), bad keys/period refused, leaving the workspace deletes the row, RPC numbers on a fixture (paused excluded, future not due, today due only when done, done swap counts, in-progress own log blocks swap, forms sent/returned, PRs deduped and in-period only).
- [ ] Write the migration; hand-update database.types.ts in generated order.
- [ ] `bash scripts/check-migrations.sh`; push; CI `db` job runs pgTAP + type diff.

### Task 2 (PR 2): web data layer + Schedule page

**Files:** Create `apps/web/src/lib/home-v2/{layout.ts,layout.test.ts,prefs.ts,overview.ts,overview.test.ts,upcoming.ts,upcoming.test.ts,activity.ts,activity.test.ts}`, `apps/web/src/app/(coach-shell)/schedule/{page.tsx,schedule-shell.tsx,schedule.module.css}`; Modify `lib/coach-home.ts` (started_at on finished logs).

**Interfaces — Produces:** `SECTION_KEYS`, `DEFAULT_ORDER`, `resolveLayout(prefs|null) → { order, hidden:Set, collapsed:Set, period }`, `moveKey(order, key, delta)`; `loadHomePrefs/saveHomePrefs`; `periodRange(period, today) → {from,to}`, `loadOverview(...)`; `upcomingRows(workouts, clients, finishedLogs, exerciseCounts, today, days=7) → UpcomingRow[]`, `dayLabel(date, today)`; `recentActivity(inputs, limit=5) → ActivityItem[]`.

- [ ] Unit tests first for every pure function (unknown/missing keys, period ranges incl. custom > 366, relative labels Today/Tomorrow/weekday, Next = first not-done from today, last-time minutes by client+name, activity merge order).
- [ ] Implement; Schedule page lists next 7 days grouped by day.

### Task 3 (PR 3): Home v2 UI + Edit mode + collapse

**Files:** Create `apps/web/src/app/(coach-shell)/home/v2/*` (home-v2-view, sections, edit-home, period-picker, css module); tests `home-v2.test.tsx`; e2e `apps/web/e2e/home-v2.spec.ts`.

- [ ] Component tests: collapsed shows header only, keyboard reorder, switches, Reset restores default.
- [ ] (The e2e for persistence needs the gate on, so it lands with Task 4.)

### Task 4 (PR 4): gate wiring

**Files:** Create `apps/web/src/lib/home-v2.ts` (`HOME_V2_EVERYONE`, `homeV2On`); Create `lib/coach-gate/internal-account.tsx` (context); Modify `app/(coach-shell)/shell-layout.tsx` (provides `internal`), `home/home-shell.tsx`.

- [ ] Unit test `homeV2On`; e2e `home-v2.spec.ts` (analytics_internal answered true in the browser): keyboard reorder + hide, pointer drag with drop line, collapse + period, Reset → reload → persisted; non-internal coach sees today's Home.
