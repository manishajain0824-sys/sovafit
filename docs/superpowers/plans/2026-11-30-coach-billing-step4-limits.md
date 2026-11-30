# Coach billing step 4: hard limits, choosing active clients, paused clients locked out, banners

Spec: `docs/superpowers/specs/2026-11-29-coach-billing-design.md` (§5, §6, §15, §17). Binding list:
`sovafit-ops/billing/step4-must-do.md` (items 1–12, M1, M3). Mockups: `sovafit-ops/mockups/billing-screens` (§3, §6, §7).

**Everything stays off.** `app_config.billing_enforced` stays false, and the client lock-out has a second switch,
`app_config.billing_lock_min_build` (null = off), so a paused client is only refused once every phone in use
understands the locked screen (must-do 11). Each task proves with tests that nothing changes while the switches are off.

Rules: TDD (pgTAP / vitest / deno test first, watch it fail, then build). Migrations from `20261130400000` up
(the admin billing PR and Step 2 take the slots before it). Every local Supabase command runs under
`lockf -k /tmp/sovafit-localdb.lock` (shared database), and
`db reset` + `test db` run in one locked command so another agent's reset can't land in between. Commit per task.

## Task 1: client lock-out and the remaining coach guards (migration `20261130400000_billing_client_lock.sql`)

- `app_config.billing_lock_min_build int` (null = off) and `private.client_lock_on()`: billing enforced and
  `ios_min_build >= billing_lock_min_build`.
- `public.my_access()` (authenticated): `{status: 'active' | 'paused' | 'none'}` for the caller as a client. Paused only
  while the lock is on. The phone reads it at launch (must-do 11).
- `private.billing_client_lock_guard()` BEFORE INSERT/UPDATE/DELETE on the client's write tables (workout logs and
  their blocks/exercises/sets, messages, meals, body metrics and measurements, form answers, task completions, client
  flags, community posts/comments/reactions, log comments): refuses `PT429 client_paused` when the caller is a paused
  client and the lock is on. Keyed on the caller, never the row, so it can't be dodged. Not final for the phone
  (it retries; it never drops a save). RLS untouched.
- Coach side: `billing_pause_guard` also covers `log_blocks`, `log_exercises`, `log_sets` (must-do 8), and a new
  messages guard refuses a coach messaging a paused client while enforced (must-do 11, "messaging them blocked too").
- Tests: off = no change (lock column null, enforced false, or build below); on = refusals; coaches, active clients,
  service role unaffected; `my_access` shape.

## Task 2: rebalancing on every limit change (migration `20261130410000_billing_rebalance.sql`)

- `public.billing_rebalance(ws)` (service role only): the wrapper Step 3's `billing_apply` calls (must-do 4).
- AFTER UPDATE trigger on `workspace_billing` when a limit input changes (status, tier, override, trial end, period
  end, market, price book): rebalance. Covers upgrade, downgrade, lapse, comp, override, trial changes, whoever writes.
- AFTER DELETE trigger on `client_invites`: a cancelled invite frees a seat (must-do 7).
- `private.billing_rebalance_all()` + pg_cron hourly: time-based changes (trial expiry, paid period end, invite
  expiry) (must-do 4, 7). No-op while off.
- AFTER UPDATE trigger on `app_config`: when `billing_enabled` or `billing_enforced` first turns on, trialing
  workspaces with no `trial_ends_at` get now() + 30 days (must-do 6); when `billing_enforced` turns on, every workspace
  is rebalanced once (must-do 5). `create_billing_row` sets the trial end for workspaces created while billing is on.
- `choose_active_clients`: capped at limit − open invites (must-do 3); takes the billing row lock before the workspace
  lock (same order as the new trigger, no deadlock). Staff can still choose (M3: owner decision pending).
- `live_sync_program` skips paused clients' assignments while enforced (must-do 1).
- `public.my_billing(ws)` (coach): status, tier, limit, seats, active/paused/open invites, trial end, next choice date,
  whether the next choice is free, enforced flag (M1: coaches read billing through this, not raw columns).
- Tests: each trigger is a no-op while off; caps; lock order; live sync skip; my_billing for coach / not for others.

## Task 3: send-invite reserves seats (migration `20261130420000_reserve_invite_seat_cas.sql` + edge function)

- `reserve_invite_seat` gains `p_expect_sent_at` / `p_cas`: rotates an existing invite only when its `sent_at` is
  unchanged, and returns null when another send won (must-do 2; keeps the double-click guard).
- send-invite calls it (insert/rotate/re-activate in one place), retries SQLSTATE 40001 up to 3 times (must-do 12),
  maps `client_limit` to "Your plan allows N clients. Upgrade, remove a client or cancel an invite to free a seat."
  with `status: 'client_limit'`, and gives the quota back.
- Tests: pgTAP CAS cases, "resend while the client accepts" (must-do 10: the lock-order path, the accepted row is not
  re-opened); deno tests for the retry, the CAS loss, the limit message.

## Task 4: friendly refusals (packages/shared + web actions + phone)

- `billingRefusal(error)` → `client_limit | client_paused | active_choice_wait | null`; `isRateLimited` no longer
  claims those PT429s (must-do 9). New `ERROR_CODES` with plain wording. `failFor` maps them; coach actions that
  write client training use `failFor`.
- Phone: log sync treats `client_paused` as "not yet" (retry, never final); messages / food / community show the
  paused wording instead of "going a bit fast".

## Task 5: coach website (banners, seats, choose active, paused clients, placeholder Subscription page)

- `lib/billing.ts`: loads `my_billing`; pure `billingBanner(state)` (one at a time: clients paused, then subscription
  ended, then trial days left in the last 14 days) and `seatsLeft`. Nothing shows while not enforced.
- Banner in the coach layout; `/settings/subscription` placeholder ("Payments are coming soon"), seat bar, pending
  invites with Cancel, link to choose active clients.
- `/clients/choose-active`: pick up to the limit (sorted by latest workout), keep N active, next change date.
- Clients list: "Paused" label; client page: paused notice, programming buttons disabled, messaging disabled.
- Invite dialog and CSV: seats left, blocked at the limit with Upgrade (→ Subscription) and Cancel invite; CSV checked
  as a whole first.
- vitest for the pure parts.

## Task 6: iPhone app locked screen

- `lib/access.ts` (pure + tested): reads `my_access()` at launch and on foreground; a failed read never locks.
- `components/paused-gate.tsx`: "Your coach has paused your account. Please contact your coach to continue." Sign out
  only. No prices or plan words (Apple).

## Task 7: types, full checks, PR

- `supabase gen types` (locked), `pnpm check`, `supabase test db`, `deno test`. Push, open PR (not merged).

## Deferred (reported in the PR)

- Read refusals inside the client's read RPCs (`last_results`, `progression_history`, …): the locked screen hides
  everything and RLS stays unchanged by rule, so reads through RLS stay possible anyway.
- `billing_apply` itself (Step 3) — it must call `public.billing_rebalance` (the trigger already covers row updates).
- Comp expiry (`comp_until`) is not read by `client_limit` yet (Step 3/5).
