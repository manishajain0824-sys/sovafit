# Client Metrics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Coach-made metrics can be for one client or all clients, clients add/log/edit their own metrics in the app, and the coach gets a bell + "New value" chip whenever a client types in a value.

**Architecture:** Each `custom_metrics` row carries its scope (`client_id`: null = all clients) and who made it (`created_by_role`); RLS hides one-client rows from everyone but that client and the coaches. `body_metrics` accepts client custom values, gets new edit/delete rules and `edited_by`/`edited_by_role`. A security-definer trigger fills a new `coach_notifications` table on client-typed values; the coach site reads it for the bell and the Clients list. Shared pure logic (scope, layout, edit rights, notification copy, client metric defaults) lives in `packages/shared/src/metrics`; the client app part is JS-only (over the air).

**Tech Stack:** Supabase Postgres (migrations, RLS, pgTAP), TypeScript, Next.js coach site (server actions, Playwright e2e), Expo/React Native client app (vitest), `packages/shared` (vitest).

**Spec:** `docs/superpowers/specs/2026-12-02-client-metrics-design.md` (source of truth). Mockups: `~/sovafit-ops/mockups/client-metrics/proposed/*.png` (the spec wins where they differ, e.g. the "Entries" frame showing no Edit at all is superseded: the client edits their own typed values).

## Global Constraints

- Database changes only through new migrations in `supabase/migrations/` with prefixes after `20261201100000` (this plan uses `20261203100000`–`20261203100300`). Never edit an old migration. (Renumbered from 20261202100000–100300, then 20261202130000–130300, to sort after main's 20261202200000_planned_swaps.)
- Every RLS policy gets pgTAP tests proving cross-workspace AND cross-client access fails. Policies use the once-per-query helpers: `workspace_id = any ((select public.my_coach_workspaces())::uuid[])`, `... my_client_workspaces() ...`, `(select auth.uid())`, `public.is_client_in(ws, uid)`. Functions: `set search_path = ''`, every name schema-qualified, `revoke execute ... from public, anon` then grant narrowly.
- Every new table with `workspace_id` gets the restrictive `coach_two_step` policy (copy from `20261128110000_metric_layouts.sql`).
- Shared logic only in `packages/shared` as pure functions with unit tests; apps import it. TDD.
- Mobile: JS only (no new native modules, no `app.json` plugin changes). Installed older builds must keep working: they drop unknown `custom:` keys (`toMetricEntries`) and read `custom_metrics` with `select('id, name, unit_label, min, max')`.
- UI follows `docs/design/ui-rules.md`; check every mobile change in Light AND Dark; moderate headline sizes.
- Units: custom kinds stay `length | weight | percent | number`, stored cm / kg / % / own label, converted per viewer.
- $0 services: no paid Supabase features; Realtime on the free plan is fine.
- No email, no push for coach notifications. Apple Health imports never notify.
- Copy (from spec/mockups): "This client only" (default) / "All clients"; "Only on <Name>'s Metrics. You can show it for all clients later."; group headers "Metrics for every client" / "Only for <Name>"; menu "Show for all clients…"; chips "<Name> only" (coach one-client), "Added by client" (coach site), "Added by you" (app); "New value" (Clients list); bell lines "<First> logged <Metric> <value>" and "<First> changed <Metric> to <value>"; bell header "Notifications" + "Mark all read"; app sheet "Add a metric", "Only you and your coach see it.", ⋯ sheet "Rename…" / "Remove…"; app detail line "Your own metric" vs "From your coach".
- Verification command: `npx -y pnpm@10.34.9 check` (plus `npx -y pnpm@10.34.9 db:test` and the named e2e specs).

## Review Focus

1. **Name clash across scopes** (client A's "Hips" vs an all-client "Hips", or widening "Biceps" when another client owns "Biceps"): expect a clear "name taken" error, never a silent duplicate or a leak of the other client's metric name to a client. → Task 1 pgTAP + Task 7 action test.
2. **A coach edits a client-entered value**: it stays the client's entry (`entered_by_role = 'client'`, the client can still edit it), `edited_by_role` becomes `'coach'`, and the coach's own edit adds no bell line. → Task 2 + Task 4 pgTAP.
3. **Scan form or Log metric used on a client with another client's one-client key** (crafted request): the database refuses with 23514 in `body_metrics` and in `save_body_measurement`. → Task 1 + Task 2 pgTAP.
4. **Paused (billing-locked) client** adds/renames a metric: refused with `client_paused` like every other client write. → Task 1 pgTAP.
5. **Layout key cap (100) when widening/adding an all-client metric** to a workspace whose layouts are near full: the RPC must fail cleanly (23514 → "Could not show it for all clients") and leave the metric unchanged (one transaction). → Task 3 pgTAP.

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261203100000_custom_metric_scope.sql` | `custom_metrics.client_id/created_by_role/created_by`, name rule, RLS, billing lock, scope check in `save_body_measurement` |
| `supabase/migrations/20261203100100_client_metric_values.sql` | `body_metrics`: client custom values, scope check, edit/delete policies, `edited_by/edited_by_role` |
| `supabase/migrations/20261203100200_metric_layouts_for_all.sql` | `show_custom_metric_for_all(uuid)`, `my_metric_layout(uuid)` |
| `supabase/migrations/20261203100300_coach_notifications.sql` | `coach_notifications` table, triggers, `mark_coach_notifications_read`, Realtime |
| `supabase/tests/custom_metric_scope.test.sql`, `client_metric_values.test.sql`, `metric_layouts_for_all.test.sql`, `coach_notifications.test.sql` | pgTAP |
| `packages/shared/src/metrics/scope.ts` (+ `test/metrics/scope.test.ts`) | scope filters, chips, widen rule, client metric defaults/validation |
| `packages/shared/src/metrics/notifications.ts` (+ test) | bell line copy, relative time |
| `packages/shared/src/metrics/layout.ts`, `catalogue.ts`, `summary.ts` | one-client tiles show unlisted; definition carries scope; edit/delete rights |
| `apps/web/src/app/(coach)/clients/[clientId]/metrics/*` | actions (scope, widen, edit all), Customize sheet, tiles chips, mark-read on visit |
| `apps/web/src/app/(coach)/clients/[clientId]/progress/load.ts` | scan form shows only this client's + all-client metrics |
| `apps/web/src/app/(coach)/notifications/{data.ts,bell.tsx,use-coach-notifications.ts,actions.ts}` | bell data, Realtime hook, popover, mark read |
| `apps/web/src/app/(coach)/{layout.tsx,coach-chrome.tsx,coach-sidebar.tsx}`, `app/(coach-shell)/shell-layout.tsx` | initial count + bell placement |
| `apps/web/src/app/(coach)/clients/{page.tsx,client-directory.tsx}` | "New value" chip |
| `apps/mobile/src/lib/{metrics-api.ts,metrics-logic.ts,metrics-view.ts}` | bundle fetch/cache, own-metric writes, tile rows for custom keys |
| `apps/mobile/src/components/metrics/{log-metric-sheet.tsx,add-metric-sheet.tsx,parts.tsx}`, `app/(app)/progress-detail/metrics.tsx` | app UI |

---

### Task 1: Custom metric scope (database)

**Files:**
- Create: `supabase/migrations/20261203100000_custom_metric_scope.sql`
- Create: `supabase/tests/custom_metric_scope.test.sql`
- Modify (assertions that change): `supabase/tests/body_scans.test.sql`, `supabase/tests/metric_layouts.test.sql` (only where a new rule changes an old expectation, e.g. archived-name reuse)

**Interfaces:**
- Produces: columns `custom_metrics.client_id uuid null references auth.users on delete cascade` (null = all clients), `created_by_role text not null default 'coach' check in ('coach','client')`, `created_by uuid default auth.uid() references auth.users on delete set null`; constraint `custom_metrics_client_made_scoped check (created_by_role <> 'client' or client_id is not null)`; insert grant adds `client_id`; NO update grant on `client_id`/`created_by_role` (widening goes through Task 3's RPC).

- [ ] **Step 1: Write the failing pgTAP test** `supabase/tests/custom_metric_scope.test.sql` (users: coach_a, a1, a2 in ws_a; coach_b, b1 in ws_b; metrics: `all_m` (ws_a, all), `a1_coach` (ws_a, client a1, coach-made), `a1_own` (inserted acting as a1)). Assertions:

```sql
-- structure
select has_column('public', 'custom_metrics', 'client_id', 'custom_metrics has client_id');
select ok(not has_column_privilege('authenticated', 'public.custom_metrics', 'client_id', 'update')
  and not has_column_privilege('authenticated', 'public.custom_metrics', 'created_by_role', 'insert'),
  'scope and creator are not writable by hand after insert');
-- created_by_role is set by the trigger, not the caller
select tests.act_as(:'a1');
select lives_ok(format($$insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
  values (%L, %L, 'Hips', 'length', 'cm', 1, 300)$$, :'ws_a', :'a1'), 'a client adds a metric for themselves');
select is((select created_by_role from public.custom_metrics where name = 'Hips'), 'client', 'marked client-made');
select throws_ok(/* a1 inserts with client_id = a2 */, '42501', null, 'a client cannot add a metric for another client');
select throws_ok(/* a1 inserts with client_id null */, '42501', null, 'a client cannot add an all-client metric');
select throws_ok(/* a1 inserts into ws_b */, '42501', null, 'a client cannot add a metric in another workspace');
-- visibility
select results_eq($$select name from public.custom_metrics order by name$$, $$values ('All m'), ('Hips'), ('Biceps A1')$$,
  'a1 sees all-client, their coach''s one-client and their own metrics');
select tests.act_as(:'a2');
select is((select count(*)::int from public.custom_metrics where client_id = :'a1'), 0, 'a2 never sees a1''s metrics');
select tests.act_as(:'b1');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 0, 'b1 sees nothing of ws_a');
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 3, 'the coach sees every metric of ws_a');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.custom_metrics where workspace_id = :'ws_a'), 0, 'coach_b sees nothing of ws_a');
-- rename / archive
select tests.act_as(:'a1');
select lives_ok(/* update name = 'Hip' where id = a1_own */, 'a client renames their own metric');
select is_empty(/* update ... where id = a1_coach returning id */, 'a client cannot rename the coach''s metric');
select is_empty(/* update ... where id = all_m returning id */, 'a client cannot rename an all-client metric');
select lives_ok(/* update archived_at = now() where id = a1_own */, 'a client removes (archives) their own metric');
select tests.act_as(:'coach_a');
select lives_ok(/* coach renames a1_own */, 'the coach renames a client''s metric');
-- names
select throws_ok(/* coach inserts all-client 'Hip' while a1 has active 'Hip' */, '23505', null,
  'an all-client name may not match any active metric in the workspace');
select throws_ok(/* a1 inserts 'All m' */, '23505', null, 'a client''s name may not match an all-client metric');
select lives_ok(/* a2 inserts own 'Hip' */, 'two clients may each have their own Hip');
select lives_ok(/* a1 re-adds 'Hips' after archiving it */, 'an archived name is free again');
select throws_ok(/* a1 un-archives the old one while the new one is active */, '23505', null, 'un-archiving re-checks the name');
-- scan form: save_body_measurement refuses another client's one-client key
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.save_body_measurement(%L::jsonb)$$, /* client a2, values {custom:<a1_coach>: 30} */),
  '23514', null, 'a scan cannot use another client''s one-client metric');
select lives_ok(/* same for client a1 */, 'a scan uses the client''s own one-client metric');
-- billing lock (mirror the setup in supabase/tests/billing_client_lock.test.sql)
select throws_ok(/* paused a1 with lock on inserts a metric */, 'PT429', null, 'a paused client cannot add a metric');
```

- [ ] **Step 2: Run and see it fail**

Run: `npx -y pnpm@10.34.9 db:test` (or `supabase test db supabase/tests/custom_metric_scope.test.sql`)
Expected: FAIL (`has_column ... client_id` not ok).

- [ ] **Step 3: Write the migration** `20261203100000_custom_metric_scope.sql`:
  - Add the three columns + constraint; indexes `custom_metrics_client_idx (client_id)`, `custom_metrics_created_by_idx (created_by)`.
  - Replace `custom_metrics_name_idx` with `create unique index custom_metrics_name_idx on public.custom_metrics (workspace_id, client_id, lower(name)) nulls not distinct where archived_at is null` (archived names become reusable — decision: a client who removes "Hips" can add "Hips" again).
  - `private.custom_metrics_before_write()` (security definer, before insert or update of name, client_id, archived_at): on insert with `auth.uid()` not null set `created_by := auth.uid()`, `created_by_role := case when new.workspace_id = any(public.my_coach_workspaces()) then 'coach' else 'client' end`; on update keep `created_by*` from `old`. Then, when the row is active (`archived_at is null`), take `pg_advisory_xact_lock(hashtextextended(new.workspace_id::text, 42))` and raise `23505` "A metric with this name already exists." if another active row in the workspace has `lower(name) = lower(new.name)` and (`new.client_id is null` OR `other.client_id is null` OR `other.client_id = new.client_id`).
  - Policies (drop + recreate `custom_metrics_select/insert/update`):
    - select: `workspace_id = any(my_coach_workspaces()) or (workspace_id = any(my_client_workspaces()) and (client_id is null or client_id = (select auth.uid())))`
    - insert check: `(created_by_role = 'coach' and workspace_id = any(my_coach_workspaces()) and (client_id is null or public.is_client_in(workspace_id, client_id))) or (created_by_role = 'client' and client_id = (select auth.uid()) and workspace_id = any(my_client_workspaces()))`
    - update using/check: `workspace_id = any(my_coach_workspaces()) or (created_by_role = 'client' and client_id = (select auth.uid()) and workspace_id = any(my_client_workspaces()))`
  - `create trigger billing_client_lock before insert or update or delete on public.custom_metrics for each row execute function private.billing_client_lock_guard()` (the guard is table-agnostic).
  - `create or replace function public.save_body_measurement(p jsonb)`: copy the body from `20261106006000_body_scans.sql` unchanged except the custom-metric lookup also requires `(v_cm.client_id is null or v_cm.client_id = v_client)`, else 23514 "The metric is not valid.". Re-apply its grants.

- [ ] **Step 4: Run all DB tests**

Run: `npx -y pnpm@10.34.9 db:test`
Expected: all pass (fix only those old assertions the new archived-name rule changes, and say so in the commit).

- [ ] **Step 5: Commit** `feat(db): scope custom metrics to one client or all clients`

---

### Task 2: Client values and edit rights in body_metrics (database)

**Files:**
- Create: `supabase/migrations/20261203100100_client_metric_values.sql`
- Create: `supabase/tests/client_metric_values.test.sql`
- Modify: `supabase/tests/body_metrics.test.sql`, `supabase/tests/metric_layouts.test.sql` (the old "only the coach logs this metric" / "coach cannot change the client's entry" / "coach cannot delete Apple Health" assertions flip)

**Interfaces:**
- Consumes: Task 1 `custom_metrics.client_id`.
- Produces: `body_metrics.edited_by uuid references auth.users on delete set null`, `body_metrics.edited_by_role text check (edited_by_role in ('coach','client'))` (both null until first edit; set by trigger, never granted).

- [ ] **Step 1: Write the failing pgTAP test** (fixtures as Task 1, plus rows: `c_man` coach-manual for a1, `a1_man` a1-manual, `a1_ah` a1 Apple Health via `sync_apple_health_metrics`):

```sql
select tests.act_as(:'a1');
select lives_ok(/* a1 inserts body_metrics custom:<a1_own>, entered_by_role 'client', manual */, 'a client logs their own metric');
select lives_ok(/* a1 inserts custom:<all_m> */, 'a client logs an all-client metric');
select lives_ok(/* a1 inserts custom:<a1_coach> */, 'a client logs their coach''s one-client metric');
select throws_ok(/* a1 inserts custom:<a2_own> */, '23514', null, 'a client cannot log another client''s metric');
select tests.act_as(:'coach_a');
select throws_ok(/* coach inserts custom:<a1_coach> for a2 */, '23514', null, 'the coach cannot log a1''s metric on a2');
-- edits
select tests.act_as(:'a1');
select is_empty(/* update c_man set value returning id */, 'a client cannot change the coach''s value');
select is_empty(/* delete c_man returning id */, 'a client cannot delete the coach''s value');
select lives_ok(/* update a1_man */, 'a client changes their own typed value');
select is((select edited_by_role from public.body_metrics where id = :'a1_man'), 'client', 'edited_by_role client');
select tests.act_as(:'coach_a');
select isnt_empty(/* update a1_man set value returning id */, 'the coach changes a client-entered value');
select is((select edited_by from public.body_metrics where id = :'a1_man'), :'coach_a'::uuid, 'edited_by is the coach');
select is((select entered_by_role from public.body_metrics where id = :'a1_man'), 'client', 'still the client''s entry');
select is_empty(/* update a1_ah returning id */, 'the coach cannot change an Apple Health value');
select isnt_empty(/* delete a1_ah returning id */, 'the coach deletes an Apple Health value');
select isnt_empty(/* delete a1_man returning id */, 'the coach deletes a client-entered value');
-- a1 may still delete own Apple Health rows (existing), and sync still updates them (existing tests keep passing)
-- cross-workspace / cross-client
select tests.act_as(:'coach_b');
select is_empty(/* update/delete any ws_a row returning id */, 'coach_b changes nothing in ws_a');
select tests.act_as(:'a2');
select is_empty(/* update/delete a1 rows returning id */, 'a2 changes nothing of a1''s');
```

- [ ] **Step 2: Run and see it fail** — `npx -y pnpm@10.34.9 db:test`; Expected: FAIL "Only the coach logs this metric."

- [ ] **Step 3: Write the migration**:
  - Add `edited_by`, `edited_by_role`; index `body_metrics_edited_by_idx (edited_by)`.
  - `create or replace function public.body_metrics_before_write()`: same as in `20261128110000` but (a) drop the "Only the coach logs this metric" block; (b) after loading `v_cm`, require `v_cm.client_id is null or v_cm.client_id = new.client_id` else 23514 "The metric is not valid."; (c) on `UPDATE` when `(new.value, new.measured_on, new.measured_at) is distinct from (old...)` and `(select auth.uid()) is not null`: `new.edited_by := auth.uid(); new.edited_by_role := case when auth.uid() = new.client_id then 'client' else 'coach' end`.
  - Drop + recreate policies in helper-array form:
    - `body_metrics_update` using/check: `(source = 'manual' and workspace_id = any(my_coach_workspaces()) and public.is_client_in(workspace_id, client_id)) or (entered_by_role = 'client' and client_id = (select auth.uid()) and workspace_id = any(my_client_workspaces()))` (the client half keeps Apple Health rows updatable for `sync_apple_health_metrics`; the app hides Edit on them).
    - `body_metrics_delete` using: `workspace_id = any(my_coach_workspaces()) or (entered_by_role = 'client' and client_id = (select auth.uid()) and workspace_id = any(my_client_workspaces()))`.
  - Insert policy unchanged (client may already insert as themselves).

- [ ] **Step 4: Run all DB tests** — Expected: all pass.

- [ ] **Step 5: Commit** `feat(db): clients log custom metrics; coach edits every typed value`

---

### Task 3: Layouts for all-client metrics + the client's layout read (database)

**Files:**
- Create: `supabase/migrations/20261203100200_metric_layouts_for_all.sql`
- Create: `supabase/tests/metric_layouts_for_all.test.sql`

**Interfaces:**
- Consumes: Task 1 columns.
- Produces:
  - `public.show_custom_metric_for_all(p_id uuid) returns void` — security definer. Caller must be coach of the metric's workspace (else 42501); metric `created_by_role = 'coach'` (else 42501 "Metrics a client made stay theirs."); not archived (else 23514). In one statement block: `update custom_metrics set client_id = null` (fires Task 1 name check → 23505), then `private.append_metric_to_layouts(ws, 'custom:'||id)`. Idempotent for an all-client metric (just re-appends).
  - `private.append_metric_to_layouts(p_workspace uuid, p_key text) returns void` — if no default row: insert one with `tile_order = array['weight_kg','body_fat_pct','smm_kg','vo2_max','waist_cm','resting_hr_bpm', p_key]`; then for every row of the workspace append `p_key` to `tile_order` when absent and remove it from `hidden`. Set `caltracker.system_write = on` locally is NOT needed (coach caller).
  - `public.my_metric_layout(p_workspace uuid) returns jsonb` — security definer, stable. Null unless `public.is_client_in(p_workspace, (select auth.uid()))`; returns `{"order": text[], "hidden": text[]}` of the caller's own row, else the default row, else null.

- [ ] **Step 1: Write the failing pgTAP test**:

```sql
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach'), 'the coach widens his one-client metric');
select is((select client_id from public.custom_metrics where id = :'a1_coach'), null::uuid, 'now for all clients');
select ok((select bool_and(('custom:' || :'a1_coach') = any(tile_order)) from public.metric_layouts where workspace_id = :'ws_a'),
  'appended to the default and every client layout');
select is((select tile_order[1:6] from public.metric_layouts where workspace_id = :'ws_a' and client_id is null),
  array['weight_kg','body_fat_pct','smm_kg','vo2_max','waist_cm','resting_hr_bpm'], 'a new default keeps the six first');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_own'), '42501', null,
  'a client-made metric cannot be widened');
select throws_ok(/* widen a one-client 'Hip' while a2 has own 'Hip' */, '23505', null, 'widening checks names');
select throws_ok(/* widen when a layout already has 100 keys */, '23514', null, 'a full layout fails cleanly');
select isnt((select client_id from public.custom_metrics where id = :'full_case'), null::uuid, 'and the metric stays one-client');
select tests.act_as(:'a1');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach2'), '42501', null, 'a client cannot widen');
select is(public.my_metric_layout(:'ws_a') -> 'order', /* a1's own row order */, 'a client reads their own layout');
select tests.act_as(:'a2');
select is(public.my_metric_layout(:'ws_a') -> 'order', /* default order */, 'a client without one reads the default');
select tests.act_as(:'b1');
select is(public.my_metric_layout(:'ws_a'), null::jsonb, 'another workspace''s client reads nothing');
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach2'), '42501', null, 'coach_b cannot widen ws_a metrics');
select ok(not has_function_privilege('anon', 'public.my_metric_layout(uuid)', 'execute'), 'anon cannot read layouts');
```

- [ ] **Step 2: Run and see it fail** — Expected: "function public.show_custom_metric_for_all(uuid) does not exist".
- [ ] **Step 3: Write the migration** (functions above; `revoke execute ... from public, anon`; grant to `authenticated`; private helper revoked from everyone).
- [ ] **Step 4: Run all DB tests** — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): show a metric for all clients; clients read their layout`

---

### Task 4: Coach notifications (database)

**Files:**
- Create: `supabase/migrations/20261203100300_coach_notifications.sql`
- Create: `supabase/tests/coach_notifications.test.sql`

**Interfaces:**
- Produces table `public.coach_notifications`:
  `id uuid pk default gen_random_uuid()`, `workspace_id uuid not null references workspaces on delete cascade`, `recipient_id uuid not null references auth.users on delete cascade`, `client_id uuid not null references auth.users on delete cascade`, `kind text not null check (kind in ('metric_logged','metric_changed'))`, `metric_key text not null`, `value numeric not null`, `body_metric_id uuid references body_metrics on delete cascade`, `measurement_id uuid references body_measurements on delete cascade`, `created_at timestamptz not null default now()`, `read_at timestamptz`, check `num_nonnulls(body_metric_id, measurement_id) = 1`.
  Indexes: `(recipient_id, created_at desc)`, partial `(recipient_id, client_id) where read_at is null`, `(workspace_id)`, `(client_id)`, `(body_metric_id)`, `(measurement_id)`.
- Grants: `select` and `update (read_at)` to authenticated; all to service_role; nothing to anon.
- RLS: select and update using/check `recipient_id = (select auth.uid()) and workspace_id = any(my_coach_workspaces())`; plus `coach_two_step` restrictive.
- `public.mark_coach_notifications_read(p_ids uuid[] default null, p_client uuid default null) returns integer` — security invoker; sets `read_at = now()` on the caller's unread rows filtered by ids and/or client; returns count.
- Triggers (security definer `private.notify_coaches_of_client_value()`):
  - `after insert or update of value, measured_on on public.body_metrics for each row when (new.source = 'manual' and new.entered_by_role = 'client')`: return unless `(select auth.uid()) = new.client_id`; on update return when value and measured_on unchanged. For every `workspace_members` row with role in ('owner','staff') of `new.workspace_id`: if an unread row for (recipient, body_metric_id) exists, update its `value`, `created_at = now()` (kind stays); else insert (`kind = 'metric_logged'` on insert, `'metric_changed'` on update).
  - `after insert on public.body_measurement_values` for client weigh-ins from older builds: only when the parent `body_measurements.source = 'client'` and caller = its `client_id`; same fan-out with `measurement_id`.
- Realtime: add `coach_notifications` to `supabase_realtime` (guarded `do` block as in `20261106011100_messages.sql`).

- [ ] **Step 1: Write the failing pgTAP test** (owner coach_a + staff coach_a2 in ws_a):

```sql
select tests.act_as(:'a1');
-- a1 logs Hips 38.2 → 2 rows (owner + staff), kind metric_logged
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 2, 'every coach of the workspace is told');
-- a1 changes it → still 2 unread rows, value updated
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and read_at is null), 2, 'an unread line is updated, not duplicated');
-- Apple Health sync → no new rows
select is(/* count unchanged after sync_apple_health_metrics */, 2, 'Apple Health imports never notify');
-- coach edits a1's value → no new rows
-- old-build weigh-in via save_body_measurement as a1 → +2 rows with measurement_id
select is(/* count */, 4, 'an older build''s weigh-in notifies too');
-- visibility
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications), 2, 'a coach sees only their own lines');
select is(public.mark_coach_notifications_read(null, :'a1'), 2, 'marking a client''s lines read');
select tests.act_as(:'coach_a2');
select is((select count(*)::int from public.coach_notifications where read_at is null), 2, 'another coach''s read state is separate');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.coach_notifications), 0, 'coach_b sees nothing of ws_a');
select tests.act_as(:'a1');
select is((select count(*)::int from public.coach_notifications), 0, 'a client sees no coach notifications');
select throws_ok($$insert into public.coach_notifications (workspace_id) values (gen_random_uuid())$$, '42501', null, 'nobody inserts by hand');
select is_empty(/* coach_a updates coach_a2's row read_at returning id */, 'a coach cannot mark another coach''s line');
```

- [ ] **Step 2: Run and see it fail** — Expected: relation `coach_notifications` does not exist.
- [ ] **Step 3: Write the migration** as specified.
- [ ] **Step 4: Run all DB tests, then regenerate types**

Run: `npx -y pnpm@10.34.9 db:test` then `npx -y pnpm@10.34.9 db:types`
Expected: pass; `packages/shared/src/database.types.ts` gains the new columns, table and RPCs.

- [ ] **Step 5: Commit** `feat(db): coach notifications when a client logs a value` (include `database.types.ts`).

---

### Task 5: Shared metric scope, layout and edit rules

**Files:**
- Create: `packages/shared/src/metrics/scope.ts`, `packages/shared/test/metrics/scope.test.ts`
- Modify: `packages/shared/src/metrics/catalogue.ts`, `layout.ts`, `summary.ts`, `packages/shared/src/analytics/error-codes.ts`, `packages/shared/src/index.ts`
- Test: `packages/shared/test/metrics/{layout,summary,custom}.test.ts`

**Interfaces:**
- Consumes: Task 4 types.
- Produces:
  - `CustomMetricRecord` gains optional `client_id?: string | null; created_by_role?: MetricEnteredBy` (optional so older call sites compile).
  - `AnyMetricDefinition` gains optional `clientId?: string | null; createdBy?: MetricEnteredBy`, filled by `customMetricDefinition`.
  - `scope.ts`:
    - `customMetricsForClient<T extends Pick<CustomMetricRecord, 'client_id'>>(customs: readonly T[], clientId: string): T[]` — `client_id` null/undefined or equal.
    - `metricScopeChip(def: AnyMetricDefinition, viewer: MetricEnteredBy, clientFirstName: string): string | null` — coach: client-made → "Added by client", coach one-client → "<Name> only", else null; client: client-made → "Added by you", else null.
    - `canShowForAllClients(c: CustomMetricRecord): boolean` — coach-made, `client_id` set, not archived.
    - `CLIENT_METRIC_RANGES: Record<CustomMetricKind, { min: number; max: number }>` = length `{1, 300}` (cm), weight `{1, 500}` (kg), percent `{0, 100}`, number `{0, 100000}`.
    - `validateClientMetric(input: { name: string; kind: CustomMetricKind; unitLabel?: string }): { ok: true; value: CustomMetricInput } | { ok: false; code: ErrorCode }` — name via `validateCustomMetricName`, unit ≤ 10 for number, range from `CLIENT_METRIC_RANGES`, `decimals: 1`.
  - `layout.ts`: `resolveMetricLayout` — an unlisted custom metric with `clientId` set now shows (unless hidden); unlisted all-client ones still hide. New `clientCustomTiles(layout: MetricLayout | null, customs: readonly CustomMetricRecord[]): AnyMetricDefinition[]` — shown custom tiles in layout order, then every non-archived client-made metric not yet included (client-made always show in the app).
  - `summary.ts`: `canEditMetricEntry(entry, viewer)` — coach: `origin === 'body_metrics' && source === 'manual'` (any enteredBy); client: unchanged. New `canDeleteMetricEntry(entry, viewer)` — coach: `origin === 'body_metrics'`; client: `origin === 'body_metrics' && enteredBy === 'client'`.
  - Error codes: `metric_widen_denied: 'Metrics a client made stay theirs.'`, `metric_widen_failed: 'Could not show it for all clients. Try again.'`, `measure_name_taken_scope: 'There is already a metric with that name for this client or for all clients.'`.

- [ ] **Step 1: Write failing tests**

```ts
// scope.test.ts
it('customMetricsForClient keeps all-client and this client''s metrics only', () => {
  expect(customMetricsForClient([all, forA1, forA2], 'a1').map((c) => c.id)).toEqual([all.id, forA1.id]);
});
it('metricScopeChip', () => {
  expect(metricScopeChip(def(forA1Coach), 'coach', 'Maya')).toBe('Maya only');
  expect(metricScopeChip(def(forA1Own), 'coach', 'Maya')).toBe('Added by client');
  expect(metricScopeChip(def(forA1Own), 'client', 'Maya')).toBe('Added by you');
  expect(metricScopeChip(def(all), 'coach', 'Maya')).toBeNull();
});
it('canShowForAllClients only for an active coach-made one-client metric', () => {
  expect([forA1Coach, forA1Own, all, archivedA1Coach].map(canShowForAllClients)).toEqual([true, false, false, false]);
});
it('validateClientMetric fills the kind''s range and 1 decimal', () => {
  expect(validateClientMetric({ name: ' Hips ', kind: 'length' })).toEqual({ ok: true, value: { name: 'Hips', kind: 'length', unitLabel: 'cm', min: 1, max: 300, decimals: 1 } });
  expect(validateClientMetric({ name: 'Reps', kind: 'number', unitLabel: 'way too long unit' })).toEqual({ ok: false, code: 'measure_unit_too_long' });
  expect(validateClientMetric({ name: '', kind: 'weight' })).toEqual({ ok: false, code: 'measure_name_invalid' });
});
// layout.test.ts
it('an unlisted one-client metric shows; an unlisted all-client one stays hidden', () => { /* resolveMetricLayout(null, null, [all, forA1]) */ });
it('a hidden one-client metric stays hidden', () => {});
it('clientCustomTiles: layout order first, then client-made ones not listed, never archived', () => {});
// summary.test.ts
it('the coach may edit any manual Metrics entry, not Apple Health or scans', () => {
  expect(canEditMetricEntry(clientManual, 'coach')).toBe(true);
  expect(canEditMetricEntry(clientAppleHealth, 'coach')).toBe(false);
  expect(canEditMetricEntry(coachManual, 'client')).toBe(false);
});
it('canDeleteMetricEntry', () => {
  expect(canDeleteMetricEntry(clientAppleHealth, 'coach')).toBe(true);
  expect(canDeleteMetricEntry(clientAppleHealth, 'client')).toBe(true);
  expect(canDeleteMetricEntry(coachManual, 'client')).toBe(false);
  expect(canDeleteMetricEntry(scanValue, 'coach')).toBe(false);
});
```

- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter @caltracker/shared test` — Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** the signatures above; export from `index.ts`.
- [ ] **Step 4: Run** the same command — Expected: PASS (both time zones).
- [ ] **Step 5: Commit** `feat(shared): metric scope, client metric rules, edit and delete rights`

---

### Task 6: Shared notification copy

**Files:**
- Create: `packages/shared/src/metrics/notifications.ts`, `packages/shared/test/metrics/notifications.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces:
  - `type CoachNotificationKind = 'metric_logged' | 'metric_changed'`
  - `coachNotificationLine(n: { kind: CoachNotificationKind; clientFirstName: string; metric: MetricRef; value: number }, units: Units): string`
  - `notificationWhen(createdAt: string, now: Date): string` — "Just now" (< 1 min), "5m ago", "2h ago" (< 24 h), "Yesterday", else `formatShortDate`. (Reuse an existing relative-time helper in `packages/shared/src/messages` if one exists instead of adding this.)
  - `unreadClientIds(rows: readonly { client_id: string; read_at: string | null }[]): Set<string>`

- [ ] **Step 1: Failing tests**

```ts
expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: 'Maya', metric: hipsDef, value: 97.03 }, 'lb')).toBe('Maya logged Hips 38.2 in');
expect(coachNotificationLine({ kind: 'metric_changed', clientFirstName: 'Maya', metric: hipsDef, value: 97.54 }, 'lb')).toBe('Maya changed Hips to 38.4 in');
expect(coachNotificationLine({ kind: 'metric_logged', clientFirstName: 'Leo', metric: 'weight_kg', value: 82.736 }, 'lb')).toBe('Leo logged Weight 182.4 lb');
expect(notificationWhen('2026-12-02T10:00:00Z', new Date('2026-12-02T12:00:00Z'))).toBe('2h ago');
expect(notificationWhen('2026-12-01T10:00:00Z', new Date('2026-12-02T12:00:00Z'))).toBe('Yesterday');
expect([...unreadClientIds([{ client_id: 'a', read_at: null }, { client_id: 'b', read_at: 'x' }])]).toEqual(['a']);
```

- [ ] **Step 2: Run** shared tests — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(shared): coach notification lines`

---

### Task 7: Coach site metric actions and loaders

**Files:**
- Modify: `apps/web/src/app/(coach)/clients/[clientId]/metrics/actions.ts`, `actions.test.ts`, `load.ts`
- Modify: `apps/web/src/app/(coach)/clients/[clientId]/progress/load.ts` (scan form list)
- Modify: the Metrics page server component that calls `loadMetricLayouts` (mark read on visit)

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces:
  - `AddCustomMetricInput = CustomMetricInput & { clientId: string; scope: 'client' | 'all' }`; `addCustomMetric(input) => Promise<{ ok: true; key: MetricTileKey; shownForAll: boolean } | ActionFailure>` — inserts with `client_id: scope === 'client' ? clientId : null`; for `'all'` then calls RPC `show_custom_metric_for_all` (failure → metric still added, `shownForAll: false`). 23505 → `measure_name_taken_scope`.
  - `showCustomMetricForAll(id: string): Promise<Outcome>` — RPC; 42501 → `metric_widen_denied`, 23505 → `measure_name_taken_scope`, else `metric_widen_failed`.
  - `saveMetricEntry`: unchanged signature; the update path now succeeds on client-entered manual rows; the 23505 fallback stays `metric_edit_denied` (Apple Health / scan ids).
  - `deleteMetricEntry`: unchanged signature (RLS now allows every row).
  - `loadCustomMetrics(supabase, workspaceId, clientId): Promise<CustomMetricRecord[]>` in `load.ts` — selects `id, name, kind, unit_label, min, max, decimals, archived_at, client_id, created_by_role` filtered `.or(`client_id.is.null,client_id.eq.${clientId}`)`; `progress/load.ts` uses it so the scan form never lists another client's metric.
  - `loadMetricDefinition(supabase, workspaceId, key, clientId)` — gains `clientId`; a metric of another client returns null (404 page, as for other workspaces).
  - `markClientMetricNotificationsRead(clientId: string): Promise<void>` in `apps/web/src/app/(coach)/notifications/actions.ts` — RPC `mark_coach_notifications_read({ p_client })`; called from the Metrics page render (fire-and-forget, errors swallowed) — decision: opening a client's Metrics tab clears that client's "New value".

- [ ] **Step 1: Failing unit tests** in `actions.test.ts` (existing mocking pattern):

```ts
it('adds a this-client-only metric with client_id and no layout write', async () => { /* expect insert({ client_id: CLIENT }), rpc not called */ });
it('adds an all-clients metric and shows it for all', async () => { /* expect rpc('show_custom_metric_for_all', { p_id }) and shownForAll true */ });
it('maps a scope name clash to measure_name_taken_scope', async () => {});
it('showCustomMetricForAll maps 42501 to metric_widen_denied', async () => {});
it('refuses a bad id before any query', async () => { expect(await showCustomMetricForAll('x')).toMatchObject({ ok: false, code: 'measure_invalid' }); });
```

- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter web test` — FAIL.
- [ ] **Step 3: Implement** the signatures above; update callers of the old `addCustomMetric` layout input.
- [ ] **Step 4: Run** web unit tests + `--filter web typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(web): add metrics for one client or all, show for all clients`

---

### Task 8: Coach site Metrics UI (Customize, tiles, entries)

**Files:**
- Modify: `apps/web/src/app/(coach)/clients/[clientId]/metrics/{customize-sheet.tsx,metrics-view.tsx,log-metric-dialog.tsx,metrics.module.css}` and the metric detail page's entry list (Edit/Delete buttons)
- Create: `apps/web/e2e/metrics-client-scope.spec.ts`

**Interfaces:**
- Consumes: Task 7 actions, Task 5 `metricScopeChip`, `canShowForAllClients`, `canEditMetricEntry`, `canDeleteMetricEntry`.
- UI decisions (match `web-form-*`, `web-menu-*`, `web-confirm-*`, `web-tiles-*` mockups):
  - Add metric form: segmented "Who it's for" — "This client only" (default) / "All clients"; helper "Only on <Name>'s Metrics. You can show it for all clients later." / for All: "On every client's Metrics, now and later."
  - Customize list: two groups "Metrics for every client" and "Only for <Name>" (one-client metrics, coach- and client-made). Row ⋯ menu on a coach one-client metric adds "Show for all clients…" → confirm dialog ("Show Biceps for all clients?" / "It appears on every client's Metrics tab. Values stay with each client." / "Show for all" / "Cancel"). Client-made rows have no such item.
  - Rename the layout switch "Use for <Name> only" → "<Name>'s own layout" (subtitle unchanged).
  - Tiles: chip from `metricScopeChip(def, 'coach', firstName)` next to the label; meta "logged by <Name>" for client entries (existing `metricEntryWho`).
  - Entries: Edit shown when `canEditMetricEntry(e, 'coach')`, Delete when `canDeleteMetricEntry(e, 'coach')`.

- [ ] **Step 1: Write the failing e2e** `metrics-client-scope.spec.ts` (helpers from `assign-helpers.ts`; a coach with two clients, phone + desktop sizes where noted):

```ts
test('a this-client-only metric shows for Maya only, with the "<Name> only" chip', ...);
  // add Biceps (default scope), log 13.4 → tile on Maya with chip "Maya only"; Leo's Metrics has no Biceps tile and Customize has no Biceps row
test('All clients: the metric shows on every client, including an existing per-client layout', ...);
test('Show for all clients… moves Biceps to "Metrics for every client" after the confirm', ...);
test('a client-made metric shows "Added by client", can be renamed and removed, but has no Show for all clients', ...);
  // seed via service client: custom_metrics row created_by_role 'client' + a body_metrics value entered_by_role 'client'
test('the coach edits and deletes a client-entered value; an Apple Health value has Delete but no Edit', ...);
test('the scan form lists only this client''s and all-client metrics', ...);
```

- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter web test:e2e -- metrics-client-scope.spec.ts` — FAIL.
- [ ] **Step 3: Implement** the UI; keep `metrics-customize.spec.ts` green (update its "Use for … only" label text and the add-metric step to pick a scope).
- [ ] **Step 4: Run** `metrics-client-scope.spec.ts metrics-customize.spec.ts body-scans.spec.ts` — PASS; screenshot Light + Dark at phone and desktop and compare with the mockups.
- [ ] **Step 5: Commit** `feat(web): one-client and all-client metrics on the Metrics tab`

---

### Task 9: Coach bell and "New value" on Clients

**Files:**
- Create: `apps/web/src/app/(coach)/notifications/{data.ts,use-coach-notifications.ts,bell.tsx,bell.module.css}` (+ `data.test.ts`)
- Modify: `apps/web/src/app/(coach)/notifications/actions.ts` (from Task 7), `apps/web/src/app/(coach)/{layout.tsx,coach-chrome.tsx,coach-sidebar.tsx,phone-tab-bar.tsx or the phone page header}`, `apps/web/src/app/(coach-shell)/shell-layout.tsx`, `apps/web/src/app/(coach)/clients/{page.tsx,client-directory.tsx,clients.module.css}`
- Create: `apps/web/e2e/coach-notifications.spec.ts`

**Interfaces:**
- Consumes: Task 4 table/RPC, Task 6 copy.
- Produces:
  - `loadNotificationCount(supabase, userId): Promise<number>` — `select('id', { count: 'exact', head: true }).eq('recipient_id', userId).is('read_at', null)`.
  - `loadNotifications(supabase, userId, limit = 30): Promise<CoachNotificationItem[]>` where `CoachNotificationItem = { id: string; clientId: string; clientFirstName: string; initials: string; line: string; when: string; unread: boolean }` (names from client profiles, metric names from `custom_metrics`, built-ins from the catalogue, values in the coach's units).
  - `loadUnreadClientIds(supabase, userId): Promise<Set<string>>` (uses `unreadClientIds`).
  - `useCoachNotificationCount(userId: string, initial: number): number` — same pattern as `useUnreadTotal` (Realtime on `coach_notifications` filtered `recipient_id=eq.${userId}`, refetch on wake).
  - `markNotificationRead(id: string)`, `markAllNotificationsRead()` server actions (RPC `mark_coach_notifications_read`).
  - `<NotificationBell placement="sidebar" | "rail" | "phone" />` — button with count badge (`aria-label` "Notifications, 2 unread"), popover/sheet: header "Notifications" + "Mark all read", rows avatar + line + "2h ago · New" + unread dot; tapping a row marks it read and navigates to `/clients/<id>/metrics`. Empty state: "Nothing new. You'll see it here when a client logs a value."
  - Placement: desktop sidebar beside the logo; tablet rail top; phone top-right of each main page header (per `web-home-phone`/`web-clients-phone`).
  - `CoachChromeProps` gains `notificationCount: number` (layout.tsx and shell-layout.tsx both pass it; a failed count → 0).
  - Clients list: "New value" chip under the name for ids in `loadUnreadClientIds`.

- [ ] **Step 1: Failing tests** — `data.test.ts`: `loadNotifications` builds "Maya logged Hips 38.2 in" for a coach in lb, and skips a row whose metric is unknown. `coach-notifications.spec.ts`:

```ts
test('a client value shows a count on the bell and "New value" on Clients; tapping the line opens Metrics and clears both', ...);
  // seed: as the client (signed-in service user JWT) insert a body_metrics manual value
test('Mark all read empties the count', ...);
test('an Apple Health import or the coach''s own value adds nothing', ...);
test('the bell is reachable at phone, iPad rail and desktop sizes', ...);
```

- [ ] **Step 2: Run** web unit + `coach-notifications.spec.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them plus `clients.spec.ts` and `client-shell.spec.ts` — PASS; Light + Dark screenshots vs `web-bell-*`, `web-clients-*`.
- [ ] **Step 5: Commit** `feat(web): notification bell and New value chip for client metrics`

---

### Task 10: Client app data layer

**Files:**
- Modify: `apps/mobile/src/lib/metrics-api.ts`, `metrics-logic.ts`, `metrics-view.ts`, `metrics-logic.test.ts`, `metrics-view.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `type MetricsBundle = { entries: MetricEntry<MetricTileKey>[]; customs: CustomMetricRecord[]; layout: MetricLayout | null }`
  - `fetchMyMetricsBundle(userId: string, workspaceId: string): Promise<MetricsBundle>` — `metric_entries` via `toMetricTileEntries`, `custom_metrics` (RLS gives all-client + own) with the Task 7 column list, `rpc('my_metric_layout', { p_workspace })`. `fetchMyMetrics` stays for the Progress tab weight tile.
  - Cache: `serializeMetricsBundle(b: MetricsBundle): string`, `parseCachedMetricsBundle(raw: string | null): MetricsBundle | null`; cache key `metrics:v2:<user>:<ws>` (v1 left untouched).
  - `saveMyMetric` input `metricKey: MetricTileKey` (otherwise unchanged).
  - `addMyMetric(workspaceId: string, userId: string, input: { name: string; kind: CustomMetricKind; unitLabel?: string }): Promise<{ id: string }>` (uses `validateClientMetric`; 23505 → `MetricNameTakenError`), `renameMyMetric(id: string, name: string): Promise<void>`, `removeMyMetric(id: string): Promise<void>` (sets `archived_at`).
  - `metric-view.ts`: `metricRows` gains `customTiles: readonly AnyMetricDefinition[]` and returns `MetricRow` with `key: MetricTileKey`, `def: AnyMetricDefinition`, `chip: string | null` (`metricScopeChip(def,'client',…)`), `owner: 'you' | 'coach' | null` (null for built-ins; detail line "Your own metric" / "From your coach"). Built-ins stay all six in catalogue order, customs after.
  - `clientEditKind` uses `canEditMetricEntry(e, 'client')`; new `clientCanDelete(entry)` = `canDeleteMetricEntry(entry, 'client')` or the old weigh-in case.

- [ ] **Step 1: Failing tests**

```ts
it('metricRows adds custom tiles after the six, with chip and owner', () => {
  const rows = metricRows(entries, '3m', 'lb', today, 'Cora', [bicepsCoach, hipsOwn]);
  expect(rows.map((r) => r.key).slice(6)).toEqual([`custom:${bicepsCoach.id}`, `custom:${hipsOwn.id}`]);
  expect(rows[7]).toMatchObject({ value: '38.2', unit: 'in', chip: 'Added by you', owner: 'you' });
  expect(rows[6]).toMatchObject({ chip: null, owner: 'coach' });
});
it('the client may edit only their own typed values', () => {
  expect(clientEditKind(coachCustomValue)).toBeNull();
  expect(clientEditKind(ownCustomValue)).toBe('metric');
  expect(clientEditKind(ownAppleHealth)).toBeNull();
});
it('a cached bundle round-trips and a malformed one reads as null', () => {});
```

- [ ] **Step 2: Run** `npx -y pnpm@10.34.9 --filter mobile test` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** mobile tests + `--filter mobile typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(mobile): load and save the client's custom metrics`

---

### Task 11: Client app Metrics UI

**Files:**
- Create: `apps/mobile/src/components/metrics/add-metric-sheet.tsx`
- Modify: `apps/mobile/src/app/(app)/progress-detail/metrics.tsx`, `apps/mobile/src/components/metrics/{log-metric-sheet.tsx,parts.tsx}`

**Interfaces:**
- Consumes: Task 10.
- UI decisions (mockups `app-bottom`, `app-add`, `app-hips`, `app-manage`, `app-log`):
  - Custom tiles under the six; "+ Add metric" outlined button after the list.
  - `AddMetricSheet` props `{ visible: boolean; workspaceId: string; userId: string; units: Units; onClose(): void; onAdded(key: MetricTileKey): void }` — "Add a metric", Name, "Measured as" chips Length / Weight / Percent / Number, hint "Shown in your units: inches." (per units), Number shows a Unit field ("like reps"), note "Only you and your coach see it.", primary "Add metric". Name clash → "You already have a metric with that name."
  - Expanded tile: line "Your own metric" + ⋯ (ActionSheet: "Rename…", "Remove…" → confirm "Remove Hips? Its tile goes away; your coach still sees its history.") for client-made; "From your coach" for coach metrics (no ⋯).
  - Log sheet: metric picker includes every shown custom tile; parse with `parseMetricInput(def, …)`; Edit only where `clientEditKind(e) === 'metric'`; Delete where `clientCanDelete(e)`.
  - No new native modules (uses existing RN ActionSheet / sheet components).

- [ ] **Step 1: Failing test** — extend `metrics-view.test.ts` with `logChoices(rows)` (pure helper in `metrics-view.ts`, `(rows: MetricRow[]) => { key: MetricTileKey; label: string }[]`): `expect(logChoices(rows).map((c) => c.label)).toEqual(['Weight','Body fat','Muscle mass','VO2 max','Waist','Resting heart rate','Biceps','Hips'])` (muscle mass stays as today if the current sheet excludes it — match the existing list and append customs).
- [ ] **Step 2: Run** mobile tests — FAIL.
- [ ] **Step 3: Implement** the helper and the UI.
- [ ] **Step 4: Run** mobile tests + typecheck + lint — PASS. On the iOS simulator against local Supabase: add Hips, log 38.2 in, rename, remove; a coach Biceps value shows with "From your coach"; no Edit on the coach's value. Screenshots iPhone + iPad, Light AND Dark; contrast guard passes. Confirm an installed older build (current TestFlight) still opens Metrics with a custom value present.
- [ ] **Step 5: Commit** `feat(mobile): add, log and manage your own metrics`

---

### Task 12: Final verification

- [ ] **Step 1:** `npx -y pnpm@10.34.9 db:reset && npx -y pnpm@10.34.9 db:test` — Expected: all pgTAP files pass (incl. 4 new).
- [ ] **Step 2:** `npx -y pnpm@10.34.9 check` — Expected: typecheck, lint, test all green across packages.
- [ ] **Step 3:** `npx -y pnpm@10.34.9 --filter web test:e2e -- metrics-client-scope.spec.ts coach-notifications.spec.ts metrics-customize.spec.ts body-scans.spec.ts clients.spec.ts` — Expected: pass.
- [ ] **Step 4:** `git diff origin/main --stat -- apps/mobile` shows no `package.json`/`app.json`/native changes (OTA-safe). `supabase db lint` (or advisors) reports no new security warnings for the new functions/table.
- [ ] **Step 5:** Commit any fixes; show the command output in the PR description (PR only when the owner asks).
