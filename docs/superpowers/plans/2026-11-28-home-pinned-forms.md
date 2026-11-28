# Home pinned forms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Coach Home gets the "Run an assessment" box and a per-coach "Pinned forms" card (Fill in, ⋯, Edit sheet), and Forms ⋯ gets Pin to Home.

**Architecture:** One new table `form_pins` (per coach user, RLS) read by a small loader and written by three server actions. Pure ordering helpers live in `packages/shared`. Home reuses `RunHero` through a shared server component and the existing `FillInDialog` for Fill in.

**Tech Stack:** Supabase Postgres + RLS + pgTAP, Next.js 16 server actions, React 19, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-28-home-pinned-forms-design.md`

## Global Constraints

- UI follows `docs/design/ui-rules.md`: `AdaptiveDialog` for the sheet, `SearchBox` + `smartFilter`, `ListRow`-style rows, `var(--ct-*)` tokens only, ≤ 1 primary button per view, switch on = `selected` track, 44px targets, Back closes one layer.
- Every screen works at 390, 820 and 1280, light and dark.
- Database change only via `supabase/migrations/20261128000100_form_pins.sql`; RLS on; pgTAP proves cross-workspace and cross-coach access fails.
- `packages/shared/src/database.types.ts` must equal `supabase gen types typescript --local` output (CI diffs it).
- Copy: card "Pinned forms", button "Fill in", menu "Unpin" / "Move up" / "Move down", header "Edit", sheet title "Pinned forms on Home", groups "Pinned · N" / "Other forms", empty "Pin forms you fill in during sessions", Forms ⋯ "Pin to Home" / "Unpin from Home".

## Review Focus

- A pinned form is deleted while Home is open → it disappears on refresh; the row's Fill in on a stale page shows the existing "form not found" error, never a crash (FK cascade; pgTAP "deleting a template removes its pins").
- A form whose stored doc can't be parsed (`doc: null`) → listed with "Can't open this form", Fill in disabled (unit-level: `PinnedForms` passes only `doc` forms to `FillInDialog`; e2e not needed).
- The save fails (offline) → the switch/order rolls back and an inline error shows (sheet keeps `ErrorText`).
- Two devices: pinning on one, reordering on another → server order wins after refresh; `setPinOrder` only updates rows that exist (never re-pins).
- A staff coach and the owner pin different forms → each sees only his own (pgTAP owner vs staff).

---

### Task 1: Shared pin-order helpers

**Files:** Create `packages/shared/src/forms/pins.ts`; modify `packages/shared/src/forms/index.ts`; test `packages/shared/test/forms/pins.test.ts`.

**Interfaces — Produces:**
- `pinnedFirst<T extends { id: string }>(items: readonly T[], pins: readonly string[]): { pinned: T[]; others: T[] }` — pinned in pin order (unknown ids dropped), others in their given order.
- `addPin(pins, id): string[]` (append; no duplicate), `removePin(pins, id): string[]`, `movePin(pins, id, by: -1 | 1): string[]` (no-op at ends), `movePinTo(pins, id, to: number): string[]` (clamped).

- [ ] Write tests: order kept, unknown ids dropped, duplicates ignored, ends no-op, clamping. Run `npx -y pnpm@10.34.9 --filter @caltracker/shared test -- pins` → FAIL.
- [ ] Implement; run → PASS. Commit `feat(shared): pin order helpers for pinned forms`.

### Task 2: `form_pins` table, RLS, pgTAP, types

**Files:** Create `supabase/migrations/20261128000100_form_pins.sql`, `supabase/tests/form_pins.test.sql`; modify `packages/shared/src/database.types.ts`.

Columns, keys, grants and policies exactly as the spec's Data model. pgTAP cases (owner Nora + staff Sam in A, coach Rafe in B, client Ivy in A): RLS on; owner pins/sees own; staff sees none of owner's and vice versa; Rafe/Ivy/anon see 0 and insert/update/delete fail or affect 0 rows; pinning B's template into A fails (42501); inserting `coach_id` fails (42501); updating `workspace_id`/`template_id` fails (42501); deleting the template removes its pins; removing Sam from A hides his pins.

- [ ] Write the test; run it inside one rolled-back transaction with the migration (see Task 6) → FAIL before the migration, PASS after.
- [ ] Hand-add `form_pins` to the generated types in generator order. Commit `feat(db): form_pins, per-coach pinned forms with RLS`.

### Task 3: Loader and server actions

**Files:** Create `apps/web/src/lib/form-pins.ts` (`loadFormPins(supabase, workspaceId, userId): Promise<string[]>`), `apps/web/src/app/(coach)/assessments/forms/pin-actions.ts` (`pinForm(templateId)`, `unpinForm(templateId)`, `setPinOrder(ids: string[])`, each `Promise<{ ok: true } | ActionFailure>`); add error codes `form_pin_failed` to the shared error catalogue.

- [ ] Actions: uuid checks; `pinForm` inserts at max+1 and treats 23505 as ok; `setPinOrder` updates position by index for the caller's rows only (≤ 50 ids). Revalidate `/home`, `/assessments/forms`. Typecheck. Commit with Task 4.

### Task 4: Home UI and Forms ⋯

**Files:** Create `assessments/run-assessment.tsx` (server, renders `RunHero`), `home/pinned-forms.tsx`, `home/pinned-forms-sheet.tsx`; modify `assessments/top.tsx`, `home/page.tsx`, `home/home-view.tsx` (slot `top` rendered under the header), `home/home.module.css`, `assessments/forms/page.tsx`, `assessments/forms/forms-view.tsx` (prop `pins: string[]`, menu item, toast).

- [ ] Card: rows with Fill in → `FillInDialog` (`forms` = the pinned sendable forms, `formId`, `clients`); `MoreMenu` Unpin / Move up / Move down (disabled at ends); Edit → sheet; empty state.
- [ ] Sheet: `AdaptiveDialog historyId="pinned-forms"`, `noKeyboardOnTouch`, `SearchBox`, groups, `role="switch"` per row, drag handle (pointer drag + ArrowUp/ArrowDown), footer status line with Undo, inline `ErrorText` on failure. Hidden handles while searching.
- [ ] Commit `feat(web): pinned forms and Run an assessment on coach Home`.

### Task 5: Playwright

**Files:** Create `apps/web/e2e/home-pinned-forms.spec.ts` (serial; seeds two uniquely named templates; cleans `form_pins` for the demo coach and the templates).

- [ ] At 390/820/1280: empty card → Edit → switch on both → "Pinned · 2" → close by Back → card lists both in order → ⋯ Move down → order swapped → keyboard reorder on the handle → ⋯ Unpin → Forms ⋯ Pin to Home → Home shows it → Fill in → "Who is it for?" → Someone else + name → `/assessments/forms/filled/<id>`; UI audit at each size. Commit `test(web): e2e for pinned forms on Home`.

### Task 6: Verify

- [ ] `npx -y pnpm@10.34.9 check` (typecheck, lint, unit). pgTAP locally only as `begin; <migration>; <test>; rollback;` via `psql` against the running stack (nothing committed); e2e left to CI (needs the migration applied, which would change the shared stack).
