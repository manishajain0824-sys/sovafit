# Swap today's workout without starting it: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Picking a workout in "Swap today's workout" changes what today's card shows (stored on the server at once, with a 1.4 s Undo) instead of starting it.

**Architecture:** A new table `planned_swaps` holds at most one "swap chosen, not done yet" per planned workout, written only through two security-definer RPCs. The phone reads it next to the existing swap logs and shows the chosen workout on Today and Workouts; Start then uses the existing swap start paths, so the saved log carries `replaces_workout_id` + `swap_kind` exactly as today. The coach site reads the same table and shows "Swapped for B · not done yet" on the planned workout instead of Missed.

**Tech Stack:** Postgres/Supabase (migration + pgTAP), `packages/shared` (vitest), Expo React Native (JS only, vitest), Next.js coach site (vitest).

**Spec:** `docs/superpowers/specs/2026-12-02-swap-without-start-design.md` (head coach approved). Builds on PR #54 (`20261129100000_workout_swap.sql`).

## Global Constraints

- Mobile change is JS-only (over the air): no new native modules, no `app.json`/plugin changes. Older builds never read `planned_swaps` and keep today's behaviour.
- Migration file name `supabase/migrations/20261202200000_planned_swaps.sql` (another branch uses 20261202100000-100300).
- Every policy has pgTAP proving cross-workspace and cross-client access fails. Swap only while `client_settings.allow_workout_swap` is on; the DB enforces it.
- Undo duration: one named constant `SWAP_UNDO_MS = 1400` (head coach). With a screen reader on, the Undo stays `SWAP_UNDO_SCREEN_READER_MS = 14000` and the change is announced (accessibility; see Task 4).
- No "Swapped from …" line on the swapped (not yet started) card. Swap button stays on it. "Build my own" still starts at once.
- The real coach's first name never appears in code, comments, commits or test data (use "coach" / seed names). Existing comments mentioning it are left alone.
- UI follows `docs/design/ui-rules.md`; check Light and Dark. Tokens only, one copper button per card.
- Tests: `npx -y pnpm@10.34.9 --filter <pkg> test`; DB: `supabase test db` against the worktree's own stack (ports 564xx, project_id `swap-wt`; never commit `supabase/config.toml`).
- Commits: Conventional Commits ending with the two trailer lines given in the task brief.

## Review Focus

1. **Coach turns swapping off after the client swapped** → the pending swap is removed (trigger), so the phone shows the planned workout again and the coach site shows nothing stale. Test in Task 1.
2. **Pending swap and the planned workout already started/done, or a swap log already exists** → `set_planned_swap` refuses (the card never offers it); a done planned workout always wins on the card. Tests in Task 1 and Task 3 (`cardSwapState`).
3. **Undo after a second swap (A→B, then B→C, Undo)** → back to B, not to A. Test in Task 3 (`undoTarget`).
4. **The chosen source becomes unusable (past log deleted / coach workout deleted)** → card falls back to the name stored on the server; Start shows the existing "Couldn't open that workout" alert, never a crash. Test in Task 3 (resolver with a missing source).
5. **Picking the original planned workout again in the sheet** (it is listed under "From your coach" while a swap is pending) → clears the swap instead of storing a swap to itself. Test in Task 3 (`swapPickAction`) and Task 1 (RPC refuses source = planned).

---

### Task 1: Database: `planned_swaps` + RPCs + pgTAP

**Files:**
- Create: `supabase/migrations/20261202200000_planned_swaps.sql`
- Create: `supabase/tests/planned_swaps.test.sql`
- Modify: `packages/shared/src/database.types.ts` (regenerated: `supabase gen types typescript --local`, then keep only the new table/functions diff if the generator reorders other things)

**Interfaces:**
- Produces table `public.planned_swaps`:
  `workout_id uuid primary key references public.workouts on delete cascade` (the planned workout swapped),
  `workspace_id uuid not null references public.workspaces on delete cascade`,
  `client_id uuid not null references auth.users on delete cascade`,
  `source_kind text not null check (source_kind in ('past','coach'))`,
  `source_id uuid not null` (a `workout_logs.id` for 'past', a `workouts.id` for 'coach'; **no foreign key**, like `replaces_workout_id`, so no new embed paths between workouts and workout_logs),
  `name text not null` (the chosen workout's name, copied by the RPC from the source),
  `created_at`, `updated_at` (touch trigger). Index on `(client_id)` and `(workspace_id)`.
- Produces RPCs (security definer, `set search_path = ''`, granted to `authenticated` only):
  - `public.set_planned_swap(p_workout_id uuid, p_source_kind text, p_source_id uuid) returns public.planned_swaps` — upsert. Refuse (`42501`/`22023`) unless: caller is the planned workout's client and `is_client_in` its workspace; `allow_workout_swap` on; `scheduled_on` between `client_today - 1` and `client_today + 1`; no non-discarded log with `workout_id = p_workout_id` and none with `replaces_workout_id = p_workout_id`; source: 'past' = caller's own `completed` log in the same workspace, 'coach' = caller's own workout in the same workspace and `<> p_workout_id`. `name` taken from the source row.
  - `public.clear_planned_swap(p_workout_id uuid) returns void` — deletes the caller's own row (no allow/day check; no-op when none).
- RLS on: select for the client (`client_id = (select auth.uid()) and is_client_in(workspace_id, client_id)`) and the workspace's coach (`is_coach_of(workspace_id)`); restrictive `coach_two_step` policy as in `20261129100000_workout_swap.sql`. No insert/update/delete grants to `authenticated` (writes only via RPCs); `service_role` full.
- Trigger on `client_settings` after update of `allow_workout_swap`: when it goes true→false, delete that client's rows in that workspace.

- [ ] **Step 1: Write `supabase/tests/planned_swaps.test.sql`** (reuse fixtures style of `workout_swap.test.sql`: `tests.create_user`, `create_workspace`, `add_client`, `create_workout`, `tests.authenticate_as` or the helper those tests use). Assertions:
  - client sets a 'coach' swap for today's workout (swap allowed) → row exists with the source's name; setting a 'past' swap replaces it (still one row).
  - refused: swap switch off; another client's workout; a workout 5 days ago; source = the planned workout itself; a past log of another client; a coach workout of another workspace; planned workout with an in-progress log; planned workout with a swap log.
  - `clear_planned_swap` removes it; clearing another client's row leaves it.
  - RLS: the client reads own row; the coach of the workspace reads it; another client of the same workspace, the other workspace's coach and anon read 0 rows; direct `insert`/`update`/`delete` as the client fails (no privilege).
  - coach switches `allow_workout_swap` off → the client's row is gone.
- [ ] **Step 2: Run** `supabase test db` (in the worktree; the stack is already started on 564xx) → new file FAILS (relation does not exist).
- [ ] **Step 3: Write the migration** with a header comment in the style of `20261129100000_workout_swap.sql` (what, who reads/writes, older builds unaffected).
- [ ] **Step 4: Apply and test**: `supabase migration up --local` (or `supabase db reset` on the worktree's own stack only), then `supabase test db` → all files PASS.
- [ ] **Step 5: Regenerate types**: `supabase gen types typescript --local > packages/shared/src/database.types.ts`; `git diff --stat` should only show the new table/functions.
- [ ] **Step 6: Commit** `feat(db): store a swap chosen for today's workout (planned_swaps)`.

### Task 2: Shared logic: the coach's line for a pending swap

**Files:**
- Modify: `packages/shared/src/logs/workout-swap.ts`, its test file (`packages/shared/src/logs/workout-swap.test.ts`, create if absent), `packages/shared/src/index.ts` export if needed.

**Interfaces:**
- Produces `export type PlannedSwapKind = 'past' | 'coach'`.
- Produces `export function plannedSwapNote(chosenName: string, scheduledOn: string, today: string): string` → `"Swapped for Upper B · not done yet"` when `scheduledOn >= today`, `"Swapped for Upper B · not done"` when earlier.

- [ ] **Step 1: Failing tests** for both strings (today, tomorrow → "not done yet"; yesterday → "not done").
- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter @caltracker/shared test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(shared): coach line for a swap not done yet`.

### Task 3: Phone data + pure logic

**Files:**
- Modify: `apps/mobile/src/lib/workout-swap-logic.ts` (+ `.test.ts`), `apps/mobile/src/lib/workout-swap-api.ts`, `apps/mobile/src/lib/use-workout-swap.ts`.

**Interfaces:**
- Produces in `workout-swap-logic.ts`:
  - `export const SWAP_UNDO_MS = 1400;` `export const SWAP_UNDO_SCREEN_READER_MS = 14000;` and `undoWindowMs(screenReader: boolean): number`.
  - `export type PlannedSwap = { workoutId: string; sourceKind: 'past' | 'coach'; sourceId: string; name: string }`.
  - `export function plannedSwapFromRow(row: unknown): PlannedSwap | null` (validates the DB row; junk → null).
  - `export function cardSwapState(p: { status: WorkoutStatus | null; swapLog: SwapLog | null; planned: PlannedSwap | null; scheduledOn: string; today: string }): 'own' | 'swap-log' | 'planned'` — status set → 'own'; else swapLog → 'swap-log'; else planned and `scheduledOn === today` → 'planned'; else 'own'.
  - `export function undoTarget(previous: PlannedSwap | null): { kind: 'clear' } | { kind: 'set'; swap: PlannedSwap }`.
  - `export function swapPickAction(plannedId: string, pick: { kind: 'coach'; id: string } | { kind: 'past'; id: string }): 'clear' | 'set'` ('clear' when a coach pick is the planned workout itself).
  - `export function pickerExcludeId(plannedId: string, current: PlannedSwap | null): string | null` — `plannedId` when nothing is pending; when pending, the current coach source id (or null for a past source), so the original shows to go back to.
  - `swapSheetCopy(plannedName)` intro for the swap case becomes: `Pick a workout to do instead of ${plannedName}. It starts when you tap Start, and your coach can see the swap.` (rest-day copy unchanged). `swapSheetIntro` updated to match.
  - `export type SwapCardView = { name: string; exercises: number | null; sets: SetRange | null; exerciseIds: string[] }` and `export function swapCardView(swap: PlannedSwap, source: { kind: 'coach'; doc: WorkoutDoc } | { kind: 'past'; log: WorkoutLogDoc; usable: ExerciseUsable } | null): SwapCardView` — coach: `planTotals(doc)`; past: counts from `swapLogFromPast(log, null, …, usable)` (exercises per block, sets as `{min,max}` of the count); null source → name only, other fields null/[].
- Produces in `workout-swap-api.ts`: `fetchPlannedSwaps(workoutIds): Promise<PlannedSwap[]>` (also writes a per-user AsyncStorage copy under `todayCacheKey('plannedSwaps', me)`), `readCachedPlannedSwaps(): Promise<PlannedSwap[] | null>`, `setPlannedSwap(workoutId, kind, sourceId): Promise<PlannedSwap>` (rpc `set_planned_swap`), `clearPlannedSwap(workoutId): Promise<void>`, `fetchSwapSource(swap): Promise<source | null>` (coach: `fetchWorkoutDetail`; past: `fetchLog` + `fetchUsableExercises`).
- Produces in `use-workout-swap.ts`: the hook also returns `planned: Record<string, PlannedSwap>`, `views: Record<string, SwapCardView>` (resolved lazily, cached per `sourceKind:sourceId`), and `choose(workoutId, pick) => Promise<boolean>`, `undo() => Promise<void>`, `undoVisible: boolean`, `undoName: string | null`. `choose` does the RPC (or clear), updates local state at once, remembers the previous swap for Undo and opens the Undo window (`undoWindowMs(await AccessibilityInfo.isScreenReaderEnabled())`), announcing `Today’s workout is now ${name}. Undo is available.` with a screen reader on. A failed write shows `Alert.alert('Couldn’t swap. Check your connection and try again.')` and returns false.

- [ ] **Step 1: Failing unit tests** in `workout-swap-logic.test.ts` for `cardSwapState` (status wins; swap log wins over planned; planned only on today), `undoTarget` (A→B→C undo gives B; first swap undo gives clear), `swapPickAction` (original → clear), `pickerExcludeId`, `plannedSwapFromRow` (junk → null), `swapCardView` (coach doc counts; past log counts with an unusable exercise dropped; null source → name only), `undoWindowMs` (1400 / 14000), new sheet intro copy.
- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter mobile test -- workout-swap-logic` → FAIL.
- [ ] **Step 3: Implement** logic, API and hook.
- [ ] **Step 4: Run** tests + `npx -y pnpm@10.34.9 --filter mobile typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(mobile): read and write the swap chosen for today`.

### Task 4: Phone UI: Today, Workouts, sheet, Undo, Preview

**Files:**
- Modify: `apps/mobile/src/app/(app)/(tabs)/today.tsx`, `apps/mobile/src/app/(app)/(tabs)/workouts.tsx`, `apps/mobile/src/components/today/today-cards.tsx`, `apps/mobile/src/components/log/swap-sheet.tsx` (only if a prop is needed), `apps/mobile/src/app/(app)/plan/[id].tsx`, `apps/mobile/src/components/today/tasks-tile.tsx` (generalise `TaskUndoBar` into a reusable `UndoBar({ message, onUndo, testID })`, keeping `TaskUndoBar` behaviour and test ids).

**Interfaces:**
- Consumes Task 3's hook and logic.
- Card for `cardSwapState === 'planned'`: the same `WorkoutCard` (Today) / `DayCard` (Workouts) as a planned workout, with the chosen name, facts from `SwapCardView` (Workouts: tags and pictures from its `exerciseIds`), overline as for a planned workout, Swap pill still shown, **no** "Swapped" chip or line. Start: coach source → `startCoachPlan(doc, plannedId)`; past source → `startPast(sourceId, plannedId)` (existing paths, so the log is a swap exactly as today). Preview/card tap: coach source → `/plan/[sourceId]?swapFor=<plannedId>`; past source → `/log/[sourceId]/summary`. Test ids: `today-workout-<plannedId>`, `start-<plannedId>` unchanged; add `swapped-pending-<plannedId>` on the card root's wrapper for tests.
- Sheet in swap mode: "From your coach" / "Repeat what you did" picks call `choose()` and close the sheet on success (busy state on the tapped row via the existing `starting` prop, e.g. `coach:<id>` / `past:<id>`). Build my own unchanged (starts at once) and best-effort `clearPlannedSwap` for that workout. `excludeId` from `pickerExcludeId`. Rest-day "Log a workout" unchanged.
- Undo bar: `UndoBar` with message `Swapped to ${name}` and an Undo button (≥ 44 pt), shown in the `Screen` footer on Today and Workouts while `undoVisible` (Today: the task Undo bar has priority only if both are up; show the swap one). `accessibilityLiveRegion="polite"`.
- `/plan/[id]` with `swapFor`: Start calls `startCoachPlan(workout.doc, swapFor)` and is offered whatever the source's own day/status; without `swapFor` nothing changes.

- [ ] **Step 1:** Wire Today and Workouts (card + sheet + Undo bar + Preview), generalise the Undo bar, add `swapFor` to `/plan/[id]`.
- [ ] **Step 2:** `npx -y pnpm@10.34.9 --filter mobile typecheck && npx -y pnpm@10.34.9 --filter mobile lint && npx -y pnpm@10.34.9 --filter mobile test` → PASS (update any existing test that asserted the old start-on-pick behaviour or the old intro copy).
- [ ] **Step 3: Commit** `feat(mobile): swapping shows the new workout on today's card with Undo`.

### Task 5: Coach site: show a swap not done yet

**Files:**
- Modify: `apps/web/src/app/(coach-shell)/client-shell/load-training.ts`, `apps/web/src/components/calendar/month-calendar.tsx`, `apps/web/src/app/(coach)/clients/[clientId]/client-calendar.tsx` (the `CalendarEntry` type), `apps/web/src/app/(coach)/clients/[clientId]/last-next-cards.tsx`; tests beside them (e.g. `apps/web/src/lib/workout-swaps.test.ts` or a new `planned-swaps.test.ts`).

**Interfaces:**
- Consumes `plannedSwapNote` (Task 2) and table `planned_swaps` (Task 1).
- `CalendarEntry` gains `swappedFor?: string` (the chosen name), set by `load-training.ts` from one `planned_swaps` read (`workspace_id`, `client_id`, `workout_id in plannedIds`; a failed read is ignored like the other swap reads) only when the entry has no `logId` and is not `swapped`.
- Calendar planned item: when `!logId && !swapped && swappedFor` → note `plannedSwapNote(swappedFor, date, today)` in the same `coachNote` style as "Swapped by client", and never Missed. Last/Next card: same note instead of nothing/Missed.

- [ ] **Step 1: Failing test** for the loader's mapping helper (extract a pure `applyPlannedSwaps(entries, rows)` into `apps/web/src/lib/workout-swaps.ts`: sets `swappedFor` only on entries without a log and not swapped) and for the calendar note (a render test if the file already has one, else the helper only).
- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter web test -- workout-swaps` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** web typecheck, lint, tests → PASS.
- [ ] **Step 5: Commit** `feat(web): coach sees a swap the client hasn't done yet`.
