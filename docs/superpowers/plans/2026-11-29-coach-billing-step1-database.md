# Coach Billing Step 1 (Database, switched off) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the billing data model, seat and pause logic to the database, fully tested, with every rule inactive until `app_config.billing_enforced` is turned on.

**Architecture:** New tables in `public` with RLS (coaches read their own workspace's rows; only the service role writes), helper functions in `private`, and BEFORE triggers that call one shared check for coach writes on client data. All enforcement short-circuits while `billing_enforced = false`, so this step changes nothing for anyone. No edge function or app code changes (those are Steps 2–4).

**Tech Stack:** Postgres (Supabase), SQL migrations in `supabase/migrations/`, pgTAP in `supabase/tests/`, generated types in `packages/shared/src/database.types.ts`.

**Spec:** `docs/superpowers/specs/2026-11-29-coach-billing-design.md` (sections 3, 6, 8.1, 15, 17).

## Global Constraints

- Migration versions must be unique and newer than main (`scripts/check-migrations.sh`); use `20261130000100`… in order.
- Every new table: `enable row level security`; every policy has a pgTAP test proving cross-workspace and cross-client access fails (CLAUDE.md).
- No changes to existing RLS policies, `is_coach_of`, or the RESTRICTIVE two-step policies (spec section 5).
- Names: **subscription / tier / billing**, never "plan" (spec section 3). Tiers: `free`, `solo`, `pro`, `studio`. Markets: `usd`, `inr`.
- Money as `bigint` minor units (cents / paise).
- Client limits: free 5, solo 15, pro 30, studio 50; trial 15.
- Prices (price book 1): USD solo 2900 / pro 3900 / studio 4900 monthly, ×10 yearly; INR solo 149900 / pro 199900 / studio 249900 monthly, ×10 yearly (GST included).
- Errors use SQLSTATE `PT429` with message `client_limit` (same style as `take_invite_quota`, `20261128200000_rate_limits.sql`).
- With `billing_enforced = false`, every new trigger and check returns without effect.

## Review Focus

1. **Billing switched off must be a true no-op**: with `billing_enforced = false`, a coach on a free-tier workspace with 50 clients can still create, edit and schedule workouts for all of them. (Task 4 test `guard_noop_when_off`.)
2. **Clients and invite acceptance never blocked**: a client writing their own `workout_logs`, and `apply_invite_plan` during invite acceptance (caller is the client or the service role), must pass even when enforced and over the limit. (Task 4 tests `client_own_writes_allowed`, `service_role_allowed`.)
3. **Library templates unaffected**: coach edits to library workouts (`workouts.client_id is null`) and their child rows are never checked. (Task 4 test `library_template_unchecked`.)
4. **Concurrent invites can't oversubscribe**: two `reserve_invite_seat` calls for the last seat; exactly one succeeds. Concurrency can't run in pgTAP, so pin the lock: the test asserts the function takes `pg_advisory_xact_lock` on the workspace key (inspect `pg_get_functiondef`), plus the sequential last-seat case. (Task 3 tests.)
5. **Workspaces created by any path get a billing row**: admin `admin_create_coach`, `scripts/provision-coach.ts`, and `tests.create_workspace` all insert into `workspaces`; each must yield exactly one `workspace_billing` row. (Task 2 test `billing_row_on_any_workspace_insert`.)

---

### Task 1: Billing tables, catalog and switches

**Files:**
- Create: `supabase/migrations/20261130000100_billing_tables.sql`
- Test: `supabase/tests/billing_tables.test.sql`

**Interfaces:**
- Produces: types `public.billing_market` (`usd`,`inr`), `public.billing_tier` (`free`,`solo`,`pro`,`studio`), `public.billing_interval` (`month`,`year`), `public.billing_status` (`trialing`,`free`,`active`,`past_due`,`lapsed`,`cancelled`,`comped`); tables `billing_tiers`, `workspace_billing`, `paused_clients`, `billing_events`, `billing_payments`, `referrals`, `promo_codes`, `promo_redemptions` with the columns listed in spec 8.1 plus `workspace_billing.active_choice_at timestamptz`; `app_config.billing_enabled boolean not null default false`, `app_config.billing_enforced boolean not null default false`.
- `billing_payments.workspace_id` and `billing_events.workspace_id`: `references workspaces on delete set null` plus `workspace_name text` snapshot (tax records survive deletion). All other new tables cascade on workspace delete.
- `promo_redemptions`: unique `(workspace_id)`. `referrals`: unique `(referred_workspace)`. `billing_events`: unique `(razorpay_event_id)`. `billing_payments`: unique `(razorpay_payment_id)`. `workspace_billing`: one live subscription enforced by `razorpay_subscription_id` unique where not null.

- [ ] **Step 1: Write the failing pgTAP test** `billing_tables.test.sql`: tables and RLS exist (`has_table`, `results_eq` on `relrowsecurity`); `billing_tiers` has 14 rows (2 markets × 3 tiers × 2 intervals + 2 free rows with `interval` null, `amount_minor` 0) with the exact amounts and limits from Global Constraints; a coach (via `tests.act_as`) can select their own `workspace_billing` and `paused_clients` rows and gets zero rows for another workspace; a client of the workspace gets zero rows; `authenticated` insert/update/delete on every new table fails (`throws_ok … 42501`); `billing_events`/`billing_payments`/`referrals`/`promo_codes`/`promo_redemptions` return zero rows to coaches; `app_config` has both switches false.
- [ ] **Step 2: Run** `supabase test db` (local stack) → `billing_tables.test.sql` FAILS (tables missing).
- [ ] **Step 3: Write the migration**: enums, tables, indexes, `alter table app_config add column …`, RLS enabled on all, select policies for coaches on `workspace_billing` and `paused_clients` using `is_coach_of(workspace_id)`, grants (`select` to authenticated on those two; all to service_role), seed the 14 `billing_tiers` rows (`price_book = 1`, `razorpay_plan_id` null).
- [ ] **Step 4: Run** `supabase migration up --local && supabase test db` → PASS (and all existing tests still pass).
- [ ] **Step 5: Commit** `feat(db): billing tables, tier catalog and switches (off)`.

### Task 2: Billing row for every workspace, and backfill

**Files:**
- Create: `supabase/migrations/20261130000200_billing_backfill.sql`
- Test: `supabase/tests/billing_backfill.test.sql`

**Interfaces:**
- Consumes: Task 1 tables.
- Produces: trigger `workspaces_billing_row` (AFTER INSERT on `workspaces`) calling `private.create_billing_row()`, inserting `workspace_billing(workspace_id, market 'usd', status 'trialing', tier_code 'free', price_book 1, trial_ends_at null)`. `trial_ends_at` null means "trial starts when billing is switched on" (set in Step 2). This replaces adding a market parameter to `admin_create_coach` in Step 1 (spec 8.1); the market is changed later by an admin action or detected at self sign-up (Step 2).
- Backfill (same migration), by id:
  - `ac9c2903-24ed-406d-8622-664fe86da4f3` (Luis Bueno Coaching) → `comped`, `comp_reason 'partner'`, `client_limit_override` null (unlimited for comped), `comp_until` null.
  - `9686a502-bc17-448f-be61-459e3a458253` (Smoke Test), `62a25fe7-44f0-467e-ab0b-222063302102` (Pat Test Gym), `ad74b837-e68c-4ce6-a06a-1b38732b4e3c` (Pump Daddy Coaching) → `comped`, `comp_reason 'test'`; also `update workspaces set is_test = true` for Pump Daddy Coaching.
  - Any other existing workspace: `is_test` → `comped`/`'test'`; otherwise `trialing` with `trial_ends_at` null. (Local and CI databases hold seeded workspaces with other ids, so "abort if unclassified" from spec 8.1 applies only as a NOTICE listing them, never an exception.)

- [ ] **Step 1: Write the failing tests**: `billing_row_on_any_workspace_insert` (create via `tests.create_workspace` → exactly one row, status `trialing`, tier `free`, market `usd`, `trial_ends_at` null); backfill semantics tested by inserting a workspace with each known id before re-running `private.billing_backfill()` (expose the backfill as a function the migration calls once) and asserting `comped`/reason and `is_test`.
- [ ] **Step 2: Run** `supabase test db` → FAIL.
- [ ] **Step 3: Implement** `private.create_billing_row()`, the trigger, and `private.billing_backfill()` (idempotent: `insert … on conflict (workspace_id) do update` only for the four known ids; `on conflict do nothing` otherwise); call it at the end of the migration.
- [ ] **Step 4: Run** `supabase migration up --local && supabase test db` → PASS.
- [ ] **Step 5: Commit** `feat(db): billing row for every workspace; comp Luis and test workspaces`.

### Task 3: Limits, seats and invite reservation

**Files:**
- Create: `supabase/migrations/20261130000300_billing_seats.sql`
- Test: `supabase/tests/billing_seats.test.sql`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `private.billing_enforced() returns boolean` (reads `app_config`).
  - `private.client_limit(p_ws uuid) returns int`: null (unlimited) for `comped`; `client_limit_override` if set; trial → 15; `active`/`past_due`/`cancelled` (before period end) → the tier's `client_limit`; `free`/`lapsed` → 5.
  - `private.seats_in_use(p_ws uuid) returns int`: client members not in `paused_clients` + open invites (`accepted_at is null and expires_at > now()`).
  - `private.is_paused(p_ws uuid, p_client uuid) returns boolean`.
  - `public.reserve_invite_seat(p_ws uuid, p_email text, p_token_hash text, p_expires_at timestamptz) returns uuid` (invite id), `security definer`, `set search_path = ''`, execute granted to `service_role` only. Takes `pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0))`; if an open unexpired invite exists for `(ws, email)`, rotates its token and returns it without counting a new seat; if an expired one exists, re-activating it counts as a new seat; otherwise inserts. When `billing_enforced()` and the limit is not null and `seats_in_use + 1 > limit`, raise `PT429` `client_limit`. Not yet called by send-invite (Step 4).

- [ ] **Step 1: Write the failing tests**: `client_limit` for each status/tier/override/comped; `seats_in_use` counts members + open invites, ignores expired invites and paused clients; `reserve_invite_seat` with enforced=false never raises; with enforced=true on a free workspace with 4 clients + 1 open invite: new email raises `client_limit`; rotating the open invite's email succeeds; an expired invite's re-activation raises when full and succeeds when a seat is free; `authenticated` cannot execute it (`42501`); `pg_get_functiondef` contains `pg_advisory_xact_lock` and `'billing_ws:'`.
- [ ] **Step 2: Run** `supabase test db` → FAIL.
- [ ] **Step 3: Implement** the functions; tests flip `app_config.billing_enforced` inside the test transaction (rolled back).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(db): client limits, seats and race-free invite reservation`.

### Task 4: Pausing guard for coach writes

**Files:**
- Create: `supabase/migrations/20261130000400_billing_pause_guard.sql`
- Test: `supabase/tests/billing_pause_guard.test.sql`

**Interfaces:**
- Consumes: Task 3 (`billing_enforced`, `is_paused`).
- Produces: `private.coach_can_write_for(p_ws uuid, p_client uuid) returns boolean` (true unless enforced and the client is paused); trigger function `private.billing_pause_guard()` raising `PT429` `client_paused` when the caller (`auth.uid()`) is not the client, is a coach of the workspace (`is_coach_of`), the row's client is paused, and billing is enforced. Service role / no JWT → allowed.
- BEFORE INSERT OR UPDATE triggers named `billing_pause_guard` on: `workouts` (client from `client_id`; skip when null = library), `workout_blocks`, `workout_exercises`, `workout_sets` (client via parent `workouts`), `program_assignments`, `client_tasks`, `client_forms`, `assessments`, `nutrition_targets`, `workout_logs` (coach-written in-person logs). For each table, read its migration for the client column name; tables keyed differently resolve the client through their parent, as above. Messages, notes (`client_notes`), goals and removal are not guarded (spec section 6).
- Live program sync runs as the service role, so the guard doesn't stop it; making it skip paused clients is Step 4.

- [ ] **Step 1: Write the failing tests**: `guard_noop_when_off` (enforced false, client paused, coach inserts/updates a client workout, block, exercise, set → succeed); with enforced true and the client in `paused_clients`: coach insert/update on each guarded table → `throws_ok 'PT429'`; `library_template_unchecked` (coach edits a library workout and its children → succeed); `client_own_writes_allowed` (the paused client inserts their own `workout_logs` → succeed); `service_role_allowed` (`set local role service_role` insert → succeed); coach writes for a non-paused client → succeed; coach can still insert `messages` and `client_notes` for a paused client.
- [ ] **Step 2: Run** `supabase test db` → FAIL.
- [ ] **Step 3: Implement** `coach_can_write_for`, `billing_pause_guard()` (one function, `TG_TABLE_NAME` decides how to find the client) and the triggers.
- [ ] **Step 4: Run** → PASS, and the full existing suite still passes (guard is off by default).
- [ ] **Step 5: Commit** `feat(db): pause guard on coach writes for paused clients (off by default)`.

### Task 5: Keep the active/paused split right on membership changes

**Files:**
- Create: `supabase/migrations/20261130000500_billing_membership_trigger.sql`
- Test: `supabase/tests/billing_membership.test.sql`

**Interfaces:**
- Consumes: Tasks 3–4.
- Produces: AFTER INSERT and AFTER DELETE triggers on `workspace_members` (role `client` only) calling `private.billing_rebalance(p_ws uuid)`, which (only when enforced and the limit is not null) pauses the newest-joined active clients beyond the limit and, when seats free up, un-pauses paused clients in order of most recent `workout_logs` activity, then join date. Insert path: a client joining an over-limit workspace is paused, never rejected. `public.choose_active_clients(p_ws uuid, p_active uuid[]) returns void` for the coach (security definer; checks `is_coach_of`; enforces the 30-day rule using `workspace_billing.active_choice_at`, the first choice after going over is free; raises `PT429` `active_choice_wait` otherwise; sets `active_choice_at = now()`).

- [ ] **Step 1: Write the failing tests**: enforced false → inserting 10 clients on a free workspace pauses nobody; enforced true → the 6th client joins paused (insert still succeeds); deleting an active client un-pauses one paused client; `choose_active_clients` with more ids than the limit raises; a second change within 30 days raises `active_choice_wait`; another coach calling it for a foreign workspace → `42501`; comped workspace never pauses.
- [ ] **Step 2: Run** `supabase test db` → FAIL.
- [ ] **Step 3: Implement** `billing_rebalance`, the triggers and `choose_active_clients`. Take the same workspace advisory lock as Task 3 inside `billing_rebalance`, after any per-user lock (lock order: user, then workspace).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(db): pause and un-pause clients as membership changes; choose active clients`.

### Task 6: Generated types, full check, pull request

**Files:**
- Modify: `packages/shared/src/database.types.ts`

- [ ] **Step 1: Regenerate types** with the command the CI `db` job uses (see `.github/workflows/ci.yml`), e.g. `supabase gen types typescript --local > packages/shared/src/database.types.ts`.
- [ ] **Step 2: Run** `pnpm check` and `supabase test db` → both pass; `scripts/check-migrations.sh` passes.
- [ ] **Step 3: Commit** `chore: regenerate database types for billing`, push, open a PR titled `feat(db): coach billing step 1 (database, switched off)` describing that nothing changes while the switches are off.
- [ ] **Step 4: Reviews**: full review, then a re-review of the migrations and RLS (product rule) before merge.
