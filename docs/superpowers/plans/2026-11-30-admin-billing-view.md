# Admin billing view (Coach Billing step 5, no payments) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show admins each coach's billing (plan, limit, seats, paused clients, trial, comp, market, status), flag coaches
who need attention, list billing events with a CSV export, and count plans on the Overview, all from the step 1 tables
and working while billing is switched off.

**Architecture:** One migration adds read-only `admin_billing_*` functions (security definer, `private.admin_require('readonly')`,
the same pattern as `admin_coaches`). The limit and seats come from the step 1 functions `private.client_limit` and
`private.seats_in_use`, so the admin site never re-implements limit rules. The admin site calls them with the admin's own
aal2 session (as every admin page does); labels, flags and Overview counts are pure functions in `apps/admin/src/lib/billing.ts`.
The CSV export goes through an audited function. Admin actions that change billing (comp, extend trial, custom limit) are
deferred: the spec routes every state change through `private.billing_apply`, which doesn't exist yet (step 4).

**Tech Stack:** Postgres (Supabase), pgTAP, Next.js 16 server components, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-coach-billing-design.md` (section 9, section 6 for limits).

## Global Constraints

- Words: "plan" is fine in the admin UI (owner-facing), but code and the database say tier / subscription / billing.
- Copy: sentence case, plain words, no pink. Table headers keep the existing caps style (`COACH`, `CLIENTS / LIMIT`).
- Test and comped workspaces: test workspaces hidden unless "Show test accounts" (`?test=1`), as elsewhere.
- Admin reads need `readonly` or higher and aal2; the export writes one `admin_audit_log` row (`export_billing_log`).
- No Razorpay payload or card details leave the database through these functions.
- Migration timestamp ≥ 20261130200000. Local DB is shared: every local supabase command under `flock /tmp/sovafit-localdb.lock`.

## Review Focus

- Workspace with no `workspace_billing` row (shouldn't happen after backfill): shows "No billing row", limit 5 (what `client_limit` returns), no crash.
- Comped workspace (unlimited): "Unlimited", never near / over limit.
- Billing switched off: nothing paused, so clients can exceed the limit; "Over limit" flag still shows the truth.
- Trial with `trial_ends_at` in the past but status still `trialing`: flagged "Trial ended", not "ends in -2 days".
- CSV cells starting with `=`, `+`, `-`, `@` (event types / errors from webhooks): escaped against spreadsheet formulas.

---

### Task 1: Migration with admin billing reads (pgTAP first)

**Files:**
- Create: `supabase/migrations/20261130200000_admin_billing_reads.sql`
- Create: `supabase/tests/admin_billing_reads.test.sql`
- Modify: `packages/shared/src/database.types.ts` (new functions only)

**Interfaces (produces):**
- `admin_billing_coaches()` → table `(workspace_id uuid, is_test boolean, has_billing boolean, status billing_status, tier_code billing_tier, interval billing_interval, market billing_market, market_flag text, client_limit integer /* null = unlimited */, client_limit_override integer, active_clients integer, paused_clients integer, open_invites integer, seats_in_use integer, trial_ends_at timestamptz, current_period_end timestamptz, cancel_at_period_end boolean, comp_reason text, comp_until timestamptz, pending_tier_code billing_tier)`; one row per workspace.
- `admin_billing_paused(p_ws uuid)` → table `(user_id uuid, name text, paused_at timestamptz)`, newest first.
- `admin_billing_events(p_ws uuid default null, p_type text default null, p_limit integer default 200)` → table `(id uuid, received_at timestamptz, event_type text, workspace_id uuid, workspace_name text, processed_at timestamptz, error text, attempts integer, next_retry_at timestamptz, razorpay_event_id text)`, newest first, limit clamped 1..1000.
- `admin_billing_event_types()` → setof text (distinct, sorted).
- `admin_billing_events_export(p_ws uuid default null, p_type text default null)` → same table as events, up to 10000 rows; audits `export_billing_log` with `{workspace_id, event_type, rows}`.
- `admin_billing_payments(p_ws uuid default null, p_limit integer default 200)` → table `(id, paid_at, created_at, workspace_id, workspace_name, is_test, amount_minor, currency, fee_minor, tax_minor, method, status, initiated_by, razorpay_payment_id)`.

- [ ] Write the pgTAP test: anon has no execute; non-admin and aal1 refused (42501); a seeded workspace with 3 clients (1 paused) and 1 open invite reports `active_clients 2, paused_clients 1, open_invites 1, seats_in_use 3, client_limit 15` while trialing, `null` when comped, the override when set; `admin_billing_paused` lists the paused client by name; events newest first, filtered by workspace and type; export writes exactly one `export_billing_log` audit row; payments listed.
- [ ] Run it; expect failure (functions missing).
- [ ] Write the migration; revoke from public/anon, grant execute to authenticated (the functions check the admin).
- [ ] `flock … supabase migration up`, rerun the test; expect pass. Regenerate types into a temp file and copy only the new function entries into `database.types.ts`.
- [ ] Commit `feat(db): admin billing read functions`.

### Task 2: Billing labels, flags and Overview counts (Vitest first)

**Files:** Create `apps/admin/src/lib/billing.ts`, `apps/admin/src/lib/billing.test.ts`.

**Interfaces (produces):**
- `type BillingRow` = a row of `admin_billing_coaches`.
- `planLabel(row): string` — `'Comped'` (status comped), `'Trial'` (trialing), `'Free'` (free / lapsed / no row), else tier name (`Solo`, `Pro`, `Studio`).
- `statusLabel(status | null): string` — `trialing → 'Trial'`, `free → 'Free'`, `active → 'Paying'`, `past_due → 'Payment failing'`, `lapsed → 'Lapsed'`, `cancelled → 'Cancelled'`, `comped → 'Comped'`, null → `'No billing row'`.
- `marketLabel(market): string` — `usd → 'USA (USD)'`, `inr → 'India (INR)'`.
- `limitLabel(limit: number | null): string` — `'Unlimited'` or the number.
- `type BillingFlag = 'over_limit' | 'near_limit' | 'trial_ending' | 'paused'`; `billingFlags(row, now): BillingFlag[]` — over: `seats_in_use > limit`; near: not over and `seats_in_use >= 0.8 × limit` (limit not null, > 0); trial_ending: status trialing and `trial_ends_at <= now + 3 days`; paused: `paused_clients > 0`.
- `flagLabel(flag, row, now): string` — `'Over limit'`, `'Near limit'`, `'Trial ends in 2 days'` / `'Trial ends today'` / `'Trial ended'`, `'2 paused'`.
- `FLAG_FILTERS` — `[{ key: 'over_limit', label: 'Over limit' }, …]`; `parseFlag(param): BillingFlag | null`.
- `billingCounts(rows, now)` → `{ byPlan: Array<{ label, count }> (fixed order Trial, Free, Solo, Pro, Studio, Comped), trialsActive, trialsEnding, nearLimit, overLimit, pausedClients }`.
- `toCsv(header: string[], rows: Array<Array<string | number | null>>): string` — RFC 4180 quoting, CRLF, formula guard (prefix `'` when a cell starts with `= + - @`, tab or CR).

- [ ] Write tests for every function with the Review Focus cases (no row, comped, over with billing off, past trial, formula cell).
- [ ] Run, expect fail; implement; run, expect pass; commit `feat(admin): billing labels, flags and counts`.

### Task 3: Coaches list and coach page billing card

**Files:** Modify `apps/admin/src/app/(admin)/coaches/page.tsx`, `apps/admin/src/app/(admin)/coaches/[id]/page.tsx`; create `apps/admin/src/components/billing-card.tsx`; CSS in `admin.module.css`.

- Coaches list: `CLIENTS / LIMIT` shows `seats / limit` with `n paused` note; new `PLAN` column (plan label + status note + market); `FLAGS` column of pills; flag filter links (`?flag=over_limit`, keeps `?test`), "All" clears.
- Coach page: one `Billing · <workspace>` panel per workspace of the coach: facts (Plan, Status, Market, Client limit, Seats in use, Trial ends, Comped, Next renewal) and a paused clients list (linked, with paused date) or "No paused clients"; payments placeholder line.
- [ ] e2e first (Task 5 specs), then build, commit `feat(admin): billing on coaches list and coach page`.

### Task 4: Billing log page, CSV export, Overview billing panels

**Files:** Create `apps/admin/src/app/(admin)/billing/page.tsx`, `apps/admin/src/app/(admin)/billing/export/route.ts`; modify `admin-shell.tsx` (menu "Billing log"), `overview/page.tsx`.

- Billing log: filters (coach workspace select via links-free `<form method="get">` with two `<select>`s and "Show"), table WHEN / COACH / TYPE / RESULT (Processed, Error, Waiting) / TRIES / ERROR, "Download CSV" link to `/billing/export?ws=&type=`, empty state "No billing events yet. They appear when payments go live."
- Export route: `requireAdmin()`, validates `ws` as UUID, calls `admin_billing_events_export`, returns `text/csv` with `content-disposition: attachment; filename="billing-log-YYYY-MM-DD.csv"`.
- Overview: "Billing" panel with plan counts and stats (Trials active, Trials ending in 3 days, Near limit, Over limit, Paused clients), and "Revenue · after payments go live" panel: when `admin_billing_payments` is empty, plain text placeholder for MRR, payments and failed payments; otherwise received (captured) totals per currency in the last 30 days and failed count, test workspaces excluded.
- [ ] e2e first, build, commit `feat(admin): billing log, CSV export and overview billing`.

### Task 5: e2e (`apps/admin/e2e/billing.spec.ts`) and existing spec update

- Seed coach + 4 clients (1 paused) via SQL, set billing to trialing ending in 2 days with override 5 → row shows `4 / 5`, flags `Near limit`, `Trial ends in 2 days`, `1 paused`; `?flag=over_limit` hides it; coach page Billing panel shows plan, limit, paused client name.
- Billing log: insert two events, filter by type, Download CSV returns header + row and writes `export_billing_log` audit row.
- Overview shows Billing panel and the revenue placeholder.
- Update `coaches.spec.ts` "0 · no plan yet" assertion to the new cell.
- [ ] Run admin e2e (own port, without functions server for these specs), unit tests, typecheck, lint; screenshots to scratchpad.
