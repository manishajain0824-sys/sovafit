# Coach billing: design

Status: draft for the owner's review (29 Nov 2026). Rewritten after two rounds of independent abuse review
(round 1: two reviewers on different models; round 2: a re-review of the fixes). Nothing here is built yet.
Supersedes the Stripe / $29-$39-$49-tier notes in `2026-11-03-coaching-app-design.md`,
`2026-11-09-admin-dashboard-design.md` and `docs/runbooks/production-checklist.md`.

## 1. Why, and what success looks like

Sovafit has no revenue. Coaches should find Sovafit, sign up on their own, try it free, and pay monthly or
yearly by the number of active clients they coach. The owner (India) and two partners (USA, India) need to
see how billing is doing without opening Razorpay.

Success:
- A coach goes from the pricing page to a working account and a paid subscription without help from us.
- Money arrives in Sovafit's Indian bank account through Razorpay: USD for US coaches, INR for Indian coaches.
- The admin dashboard shows revenue, who pays, who is about to stop, and anything that needs a human.
- Nothing that works today breaks. Clients never lose access to their app because of their coach's billing.
- The offering can't be used for free beyond what we intend (section 15).

Non-goals (this project): payments inside the client iPhone app (Apple rule); coaches charging their own
clients; gym accounts with several trainers (priced and shown as "coming soon", built later); Android.

Anti-goals: a client can't see their workout because the coach's card failed; a coach is charged twice, the
wrong amount, or after cancelling; Luis or a test workspace is billed; data deleted for not paying; billing
slows down or breaks invites, sign-in or two-step security.

## 2. Prices (decided)

Every plan includes every feature; only the number of active clients differs. Yearly = 10 × monthly (two months free).

| Plan | Active clients | USA | India (GST incl.) | Yearly |
|---|---|---|---|---|
| Free | 5 | $0 | ₹0 | – |
| Solo | 15 | $29 | ₹1,499 | $290 / ₹14,990 |
| Pro | 30 | $39 | ₹1,999 | $390 / ₹19,990 |
| Studio | 50 | $49 | ₹2,499 | $490 / ₹24,990 |
| More than 50 | custom | Contact us | Contact us | custom |

**Gym plans (shown as "Coming soon", not sold yet; prices set from research on 29 Nov: below Trainerize/Everfit gym plans in the USA, within what Indian gyms spend on software).** One account for a
gym, its trainers and their clients. Needs a Gym → Trainers → Clients setup (Luis is designing the gym
features). Very few coaches have more than 80 clients, so large plans are for gyms; a trainer who brings their
gym gets a discount.

| Gym plan | Trainers | Clients | USA | India |
|---|---|---|---|---|
| Gym Starter | 4 | 100 | $119 | ₹3,499 |
| Gym Growth | 8 | 250 | $219 | ₹6,499 |
| Gym Pro | 12 | 500 | $299 | ₹9,999 |

Trial: 30 days, every feature, up to 15 clients (same as Solo), no card. Then Free.

Early-coach price lock: coaches who sign up before a published date and subscribe within 60 days keep that
price-list version for as long as they stay subscribed (and up to 90 days after cancelling).

Referrals: the new coach gets the normal trial. The referring coach earns one free month (value capped at the
lower of the two coaches' monthly prices, converted at the day's rate) once the new coach has made their
**second** full-price monthly payment, or is 45 days into a paid yearly plan, and is still paying and not
refunded. At most 3 free months per coach, and only while the referrer is paying. Influencer coaches get
20–30% for 12 months, handled by hand at first.

## 3. Words we use

"Plan" already means a client's workout plan in the code (`client_invite_plan_items`, the phone's "plan"). So:
- In code and the database: **subscription**, **tier** (free, solo, pro, studio), **billing**. Never "plan".
- **Market**: `usd` or `inr`. Detected from location at sign-up, confirmed by how the coach actually pays (section 7).
- **Active client**: a `workspace_members` row with role `client` that is not paused. Coach-managed clients
  without a login (product-decisions §7) count too, from the day that feature ships.
- **Paused client**: over the coach's limit (section 6). Their app works fully; the coach can't change their programming.
- **Seats in use**: active clients + open (unexpired, unaccepted) invites.

## 4. A coach's life, step by step

1. **Finds us** on sovafit.app (public pricing page) or a partner link (`?ref=` referral or `?promo=`).
2. **Signs up**: name, business name, email, password, Turnstile (country detected automatically, section 7); email verified; then the existing
   two-step setup. Workspace created with a provisional market and a trial ending in 30 days.
3. **Trial (30 days)**: everything works, up to 15 clients. Emails on day 23 and day 28.
4. **Chooses a plan**: Settings → Subscription, pays in Razorpay Checkout (a pop-up on our page).
   - **Solo during the trial**: first charge on the day the trial would end; nothing changes until then.
   - **Pro or Studio during the trial** (needs more than 15 clients): charged now; the higher limit applies as
     soon as Razorpay confirms the payment. The trial covers Solo-size use only.
5. **Trial ends without paying** → Free (5 clients). Over 5 → the coach picks who stays active (section 6).
6. **Paid**: renews automatically. Receipt by email.
7. **Upgrades**: the higher limit applies when Razorpay confirms the payment, not when the button is pressed.
   **Downgrades**: at the end of the paid period, with a warning beforehand showing how many clients will be paused.
8. **Payment fails**: Razorpay retries. Email plus a banner with "Update payment". When Razorpay stops
   retrying (`halted`), the subscription lapses → Free limits apply.
9. **Cancels**: stays paid until the period ends, then Free. Can undo before then.
10. **Comes back**: chooses a plan again; the price lock applies only within its rules (section 2).

## 5. What clients see

Clients of an **active** (non-paused) seat are never affected by their coach's billing.

A **paused** client (over the coach's limit, section 6) is **locked out** of the app (owner decision, 29 Nov,
to avoid workarounds such as following a visible program without the coach paying). After sign-in they see
only a calm screen: "Your coach has paused your account. Please contact your coach to continue." No program,
history, logging or messages while paused. The client app never mentions prices, plans or upgrading (Apple
rule). Nothing is deleted; when the coach makes them active again, everything is back exactly as it was.

Enforcement for clients: while `billing_enforced`, the server refuses a paused client's reads and writes of
coaching data through dedicated checks (a `my_access()` status the app reads at launch, and refusals on log
saves, messages and the client's data functions), plus the locked screen in the iPhone app. It is switched on
only after the minimum iPhone build understands the locked state, so older builds never try to save a session
the server refuses
(older builds treat a refused save as final and could drop a logged workout). We still do not change
existing row-level security policies for billing; the checks live in functions and triggers.

## 6. Limits: hard, with no grace period

- **Adding clients**: invites (dialog, CSV, admin) are refused when seats in use would exceed the limit:
  "Your plan allows 15 clients. Upgrade, remove a client or cancel an invite to free a seat." CSV uploads are
  checked as a whole first. Pending invites show in the seat bar with one-tap cancel.
- **Accepting an invite is never blocked.** If a client joins while the coach is over the limit (rare: they
  downgraded after inviting), they join paused.
- **Going over the limit without adding anyone** (trial ends, downgrade takes effect, lapse, refund/dispute):
  the coach immediately chooses which clients stay active, up to the limit. If they don't choose, the most
  recently active clients stay active automatically. The rest are **paused**.
- **Paused clients** (owner decision, 29 Nov). The client is locked out of the app until the coach makes them
  active again (section 5); nothing is deleted. For the coach:
  - **Blocked** (new work for the client): creating, assigning or editing programs and workouts (including
    sets and weeks); scheduling or copying workouts; tasks; forms and assessments; nutrition targets; logging
    an in-person session for them. Live program sync skips them.
  - **Still allowed**: viewing their history, notes, and removing the client. (Messaging is paused too, since the
    client is locked out.)
- **Changing who is active**: the first choice when a coach goes over the limit is free. After that the coach
  can change which clients are active **once every 30 days** (the Subscription page shows the next date).
  Upgrading un-pauses clients instantly; a client who leaves (removed or deleted their account) frees a seat
  for a paused client straight away. Owner admins can reset the 30-day wait for a genuine mistake (audited).
  This stops coaches rotating a small free allowance across many clients.
- **Warnings come before, not after**: trial reminders (7 and 2 days), downgrade warning, failed-payment
  emails while Razorpay retries. Gentle wording; every banner says nothing is lost.
- **Admin override**: owner admins can set a custom limit or comp a workspace (audited, with an expiry; section 9).

## 7. Market (USD or INR)

- **Set automatically from location.** The pricing page and sign-up read the visitor's country from their
  connection (the `CF-IPCountry` header Cloudflare adds to every request, read as an ordinary header so the
  app stays portable; a free IP-lookup fallback if it's missing). India → rupee prices, everywhere else →
  dollars. No form field to pick and **no link to see the other country's prices** (owner decision, 29 Nov: US
  visitors must never see Indian prices). A coach who is travelling sees the prices for where they are; their
  account keeps the market detected at sign-up, and only an admin can change it (genuine cases via support).
- **Confirmed on every charge**: an INR subscription paid with a non-Indian card or from abroad is flagged
  for an admin (not auto-cancelled, so expats in India aren't hurt). The admin can approve, or switch the
  workspace to USD, which ends the INR subscription at period end and asks the coach to re-subscribe in USD.
- Location can be faked with a VPN, so it is never the only check: the payment check above is what counts.

## 8. Building blocks

### 8.1 Database (one migration per step; reviewed and re-reviewed per product rules)

All new tables have RLS on. Coaches may **read** their own workspace's billing rows; only the service role
writes. pgTAP tests for every policy, including cross-workspace reads.

- `billing_tiers`: `code`, `market`, `interval`, `amount_minor`, `client_limit`, `razorpay_plan_id`,
  `price_book` (version), `active`, `sort`. 2 markets × 3 paid tiers × 2 intervals = 12 rows per price book, plus Free.
- `workspace_billing` (one row per workspace): `market`, `market_flag`, `status` (`trialing`, `free`,
  `active`, `past_due`, `lapsed`, `cancelled`, `comped`), `tier_code`, `interval`, `price_book`,
  `pending_tier_code`, `client_limit_override`, `trial_ends_at`, `current_period_end`,
  `cancel_at_period_end`, `cancelled_at`, `razorpay_customer_id`, `razorpay_subscription_id`,
  `replacement_subscription_id`, `subscription_ends_at` (Razorpay `total_count`), `past_due_since`,
  `comp_reason`, `comp_until`, `referral_code`, `referred_by_workspace`, `free_months_earned`,
  `free_months_used`, `promo_code`, `promo_discount` (separate from the locked price), `signup_ip_country`,
  `normalised_email`, `timezone`, `updated_at`.
- `paused_clients` (`workspace_id`, `user_id`, `paused_at`): who is over the limit. `workspace_billing` also
  stores `active_choice_at` (last time the coach changed active clients) for the 30-day rule.
- `billing_events`: every webhook as received; `razorpay_event_id` unique; `processed_at`, `error`, retries.
- `billing_payments`: `razorpay_payment_id` unique, amount, currency, fee, tax, method, card network / last4 /
  issuer country or UPI id (for duplicate and market checks), status, `initiated_by` (`customer`, `admin`,
  `system`) for refunds, `paid_at`. **Not deleted with the workspace** (`set null` + name snapshot): tax records.
- `referrals`: referrer, referred (unique), status (`signed_up`, `paid_once`, `qualified`, `rewarded`, `void`),
  qualifying dates, void reason.
- `promo_codes` (code, kind `percent_off` < 100% or `extra_trial_days`, value, market, months, max uses,
  expiry, partner label, Razorpay offer id) and `promo_redemptions` (**unique per workspace**).
- `app_config`: `billing_enabled`, `billing_enforced` (both false at first).
- Functions: `private.client_limit(ws)`, `private.seats_in_use(ws)`, `private.is_paused(ws, client)`,
  `private.coach_can_write_for(ws, client)` (one shared check), `public.my_billing()`,
  `private.billing_apply(...)` (the only writer of state changes), admin RPCs and owner-only audited actions.
- **Race-free seats**: one RPC takes a **per-workspace** advisory lock (the existing locks in
  `accept_invite_for` / `claim_invites` are per user), counts seats, and inserts or re-activates the invite in
  one transaction. Lock order: user, then workspace. Re-activating an expired invite counts as a new seat
  (today send-invite extends expired invites without counting them).
- **Pausing enforced in one place**: `coach_can_write_for` is called by `assign_program`, `schedule_workout`,
  `copy_client_workout`, `copy_program_week`, `duplicate_program`, `create_client_workout(_row)`,
  `save_workout`, `copy_workout(_children)`, `set_program_weeks` (checked per assigned client) and
  `live_sync_program` (skips paused clients), plus BEFORE INSERT/UPDATE triggers on `workouts`,
  `workout_blocks`, `workout_exercises`, `workout_sets` and `program_assignments` that run the check when the
  caller is the coach (not the client, not the service role, not inside `apply_invite_plan`). Scheduling is a
  direct insert into `workouts`, so the trigger covers it (there is no `schedule_workout` function).
- An AFTER INSERT/DELETE trigger on `workspace_members` keeps the active/paused split right on every path
  (token accept, `claim_invites` at sign-in, admin move, remove).
- `admin_create_coach` gains a market parameter and creates the billing row.
- **Backfill by workspace id**, not name: Luis Bueno Coaching → comped (partner, no expiry); Smoke Test, Pat
  Test Gym, Pump Daddy Coaching → comped (test). The migration aborts if any workspace is left unclassified.

### 8.2 Server functions

Each needs a `[functions.x]` block in `supabase/config.toml`, the root `package.json` lists, and secrets in
`deploy-staging.yml`.

- `billing-checkout` (coach JWT; workspace taken from the signed-in owner, never the request; staff, comped
  and test workspaces refused): locks the billing row, reuses a not-yet-paid subscription, refuses if one is
  live (except a planned replacement), creates the Razorpay subscription with the maximum `total_count`, and
  returns its id for Checkout. Never trusts a price from the browser; promo codes only before the first charge.
- `billing-webhook` (no JWT; HMAC SHA256 signature over the raw body): stores the event once, maps it to a
  workspace by the stored subscription id (never `notes`), checks plan and amount against `billing_tiers`,
  re-reads the subscription from Razorpay before changing state (events can arrive out of order), then calls
  `billing_apply`. Events: `subscription.authenticated` (not "active", not revenue), `.activated`,
  `.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `.updated`, `payment.failed`,
  `refund.processed`, `payment.dispute.*`. Answers 200 after storing; failures are retried by a job and flagged.
- `billing-manage` (coach JWT): upgrade (limit rises on the paid webhook; on UPI, a replacement subscription
  is created and the old one cancelled only after the new one is charged, with unused days refunded),
  downgrade at period end, cancel / undo, update payment method, choose active clients.
- Scheduled jobs (pg_cron): trial reminders and expiry; lapse on `halted`; referral qualification; failed-event
  retries; 60-day warning before a subscription's `total_count` ends; nightly **reconciliation** that copies
  Razorpay's state into ours, never auto-cancels anything, and flags differences: missing webhooks, payments,
  Razorpay subscriptions with no workspace, comped workspaces with a live subscription, and subscriptions we
  think are cancelled but still charge.
- Deleting a coach account or workspace cancels the Razorpay subscription first and stops if that fails.

### 8.3 Coach website

- **Public** (sovafit.app): Pricing (with Gym plans "Coming soon" and a register-interest form), Sign up,
  Terms with payment terms, **Refund and cancellation policy** (Razorpay requires it), Contact. The apex
  redirect in `proxy.ts` needs exceptions for these.
- **Sign-up**: Turnstile, rate limits, normalised email uniqueness (strip `+tag`, Gmail dots), disposable
  domains blocked; captures `ref` and `promo` (not both).
- **Settings → Subscription**: tier and status, "12 of 15 clients" bar with pending invites, choose active
  clients, next payment, payment method, invoices, change plan, cancel/undo, referral link and months earned, promo box.
- **Banners** (one at a time): trial days left; payment failed; over the limit / clients paused; lapsed.
- **Invite dialog and CSV**: seats left; block with Upgrade and Cancel-invite options.
- **Paused clients**: a "Paused" label on the client, with programming controls disabled and the reason shown.
- **CSP**: Razorpay Checkout origins added (report-only first).
- Three screen sizes; mockups approved before building.

### 8.4 Emails (Resend, owl-logo templates)

Welcome; 7 and 2 days left; trial ended; receipt; payment failed / fixed; plan changed; downgrade warning;
clients paused; cancellation; referral earned; subscription ending soon. Dates in the coach's time zone.
Resend free allows 100 emails a day; upgrade ($20) before about 50 coaches.

### 8.5 iPhone app

No change. No prices, plans or links (Apple). No new fields sent to it.

## 9. Admin dashboard

Money in both currencies with an INR total at the day's rate; test and comped workspaces listed but excluded from money figures.

- **Overview → Revenue**: MRR (yearly ÷ 12) by currency and total; paying, trialing, free, past due, lapsed,
  comped; new and cancelled this month; MRR movement (new, upgrades, downgrades, cancellations); trial → paid
  (30 / 90 days); average revenue per paying coach; tier mix; monthly vs yearly; money received after fees and
  GST; failed payments; renewals and trials ending in 7 days; paused clients in total.
- **Coaches list**: tier, status, active / paused / limit, MRR, market, flags, next renewal; filters.
- **Coach page → Billing**: history; Razorpay ids (links); payments; referrals; promo; months earned/used;
  market flags; possible duplicates. Owner-only audited actions: comp (reason and expiry), extend trial,
  custom limit, grant a free month, approve market, switch market, cancel subscription, note.
- **Promo codes**: create, pause, expire; redemptions; paying coaches and MRR per code.
- **Referrals**: top referrers; pending, rewarded, void (with reason).
- **Billing log**: webhook events and retries; reconciliation differences.
- **Needs attention**: payments failing; market flags; possible duplicate accounts (same normalised email,
  payment identity, device or IP); second Free/trial workspace from the same identity (held for approval);
  webhook errors; reconciliation mismatches; coaches near their limit; trials ending with real usage.
- **Weekly digest** to all three stakeholders: comps, overrides, granted months, refunds. Every comp except
  Luis has an expiry.
- **Accountant export**: payments by month with currency, amount, Razorpay fee, GST on the fee, payment id.
- **Partners** (later): admin roles limited to one market.

## 10. How we make sure nothing breaks

1. Everything ships behind `billing_enabled` and `billing_enforced` = false.
2. Existing workspaces backfilled as comped (by id) in the first migration.
3. No RLS changes to existing tables; enforcement in functions and triggers for coach writes only.
4. Clients never blocked; accepting an invite always works.
5. Razorpay test mode end to end in staging: sign up → trial → pay → renew → fail → halted → recover →
   upgrade (card and UPI) → downgrade → cancel → refund → dispute → referral reward.
6. Tests: pgTAP (limits, seats, races, pausing at every write path, comped, RLS of new tables); Deno (webhook
   signature, duplicates, out-of-order, unknown events, each event's effect, checkout ignores browser prices);
   vitest (banners, subscription page, invite seats, paused client UI); Playwright (sign-up, trial, invite
   blocked, choose active clients, upgrade, admin billing card); generated types updated.
7. Reviews: full review and re-review for migrations, RLS, sign-up, webhook.
8. Deploys: not on US-Eastern evenings; automatic smoke test.
9. Rollback: turn the switches off; webhooks keep recording.

## 11. Before we can charge anyone

- **Razorpay**: KYC; website with pricing, terms, privacy, refund policy, contact; international payments and
  recurring international cards enabled (enquiry sent 29 Nov); Plans created per tier, market and interval
  (12) in test and live mode; Razorpay offers for promo codes.
- **CA (GST)**: registration now or later; LUT for exports; splitting GST-inclusive prices (₹1,499 ÷ 1.18);
  credit notes for pro-rata refunds; USD paid by Indian residents; place of supply.
- **Supabase Pro ($25/month)** before the first paying coach (Free pauses idle projects, no restorable backups).
- **Terms of service** with payment, renewal, cancellation and refund terms. Refund policy: monthly plans not
  refunded; yearly plans pro-rata within 7 days.

## 12. Order of work

| Step | What | Coaches see it? |
|---|---|---|
| 0 | Razorpay account and KYC, international recurring; legal pages; CA on GST | No |
| 1 | Database: tables, tiers, backfill, seats, pausing, switches off | No |
| 2 | Self sign-up, trial, pricing page (behind `billing_enabled`) | No |
| 3 | Checkout, webhook, Subscription page, emails (Razorpay test mode) | No |
| 4 | Hard limits, choose active clients, paused clients, banners (behind `billing_enforced`) | No |
| 5 | Admin: revenue, coach billing card, log, flags, digest, export | Admins only |
| 6 | Referrals and promo codes | No |
| 7 | Mockups approved → full test pass in staging → live keys → switches on | Yes |

Each step is its own pull request, reviewed and tested, and safe to deploy because the switches are off.

## 13. Later

Gym accounts (Gym → Trainers → Clients) and gym plans; influencer payouts; partner-scoped admin views;
coach-managed clients in seat counts (from day one of that feature; converting one to a login client is not a
free seat); a re-add ledger if seat rotation (remove, add, re-add the same client) becomes a problem; Paddle
as a US backup if Razorpay renewals prove unreliable.

## 14. Open questions

B. **Razorpay** (asked 29 Nov): exact fees; recurring USD on international cards; free month mid-subscription
   (add-on credit or moved charge date; pausing may break UPI mandates); proration; card identity fields
   available for duplicate checks; whether the card-check authorisation is auto-refunded.
D. **Owner**: Supabase Pro ($25/month) before go-live.
E. **CA**: the GST questions in section 11.

(Decided: A, hard limit with paused clients, section 6; C, self sign-up is open to everyone at launch, with the duplicate-account protections in section 15.)

## 15. Abuse protections (from two review rounds)

| Risk | Protection |
|---|---|
| Fill up in the trial or one paid month, then stop paying | Trial capped at 15; hard limit; over-limit clients paused: coach can't program them and the client is locked out |
| Preload a year of programming, then edit it for free | Pausing blocks edits too, not only new assignments |
| Rotate a small allowance across many clients | Active clients can be changed only once every 30 days |
| Pretend to be in India to pay less (VPN) | Market detected from location, then confirmed on every charge by the card / UPI; mismatches flagged for admin; switch to USD |
| Seat-check race (two invites or accepts at once) | Per-workspace lock; check and write in one transaction |
| Resend expired invites to bypass seats | Re-activation counts as a new seat |
| Upgrade, invite, then cancel before paying | Limit rises only on the paid webhook |
| Pro/Studio during the trial for free | Tiers above Solo charge immediately |
| Refund or chargeback after filling up | Disputes and customer refunds lapse at once and void referrals; our own refunds don't |
| Self-referral with alias accounts | Second full-price payment; reward capped; void on same payment identity or normalised email; IP only flags |
| Promo stacking, leaked codes cutting existing revenue | One per workspace; only before the first charge; below 100%; expiry and max uses required |
| Double subscriptions (double charge) | Row lock; one live subscription (plus a planned replacement); unexpected ones flagged |
| Many Free workspaces or rolling trials | Normalised email, disposable domains blocked, second workspace from same identity held for approval |
| Price lock stretched forever | Version locked while subscribed; ends 90 days after cancelling; sign-up date and 60-day rule |
| Subscriptions silently ending after their count | Maximum count; 60-day warning; `.completed` handled |
| Reconciliation hurting coaches | Copies Razorpay's state, never auto-cancels, flags differences |
| Insider comps and overrides | Owner-only, audited, expiring, in a weekly digest to all three stakeholders |
| Tax records lost on deletion | Payments and events kept when a workspace is deleted |
| India yearly renewals failing on UPI (above ₹15,000 needs an OTP each time) | Pro and Studio yearly in India by card, or a "pay your renewal" link |

## 16. Approaches considered

- **Razorpay Subscriptions (chosen)**: Razorpay creates and renews charges; we mirror state from webhooks
  and nightly reconciliation. One provider for both markets, money lands in India. Risks: US card renewals and
  free-month handling to confirm.
- **Paddle for the USA, Razorpay for India**: better US tax and cards, but two providers and two webhook
  formats. Kept as a backup.
- **Our own renewals with saved cards**: full control, but we would own retries, card rules and RBI e-mandate
  rules. Too risky for a small team.

## 17. Builder-check decisions (29 Nov)

A fresh reviewer read this as the engineer who will build it. Answers and decisions:

- `app_config` already exists (single row, readable by anyone); Step 1 adds the two switch columns to it.
- `workspaces.is_test` exists; the backfill also sets it on Pump Daddy Coaching; checkout refuses test workspaces.
- Reuse `admin_role` owner checks, `admin_require_owner_fresh` and `private.admin_audit` for billing actions.
- Only the workspace `owner` member can pay (`member_role` `staff` cannot).
- Seats: a new `private.reserve_invite_seat(ws, email, …)` takes the workspace lock, counts seats and inserts or
  re-activates the invite; send-invite calls it (wired in Step 4; Step 1 adds the function). Rotating an
  unexpired invite is not a new seat. Invites to people who can't accept (coach accounts, other coaches'
  clients) still count, so membership isn't leaked; the coach can cancel them.
- "Most recently active" when the coach doesn't choose: latest workout log, then join date.
- `billing_tiers`: one Free row per market (no interval, amount 0). Money as integer minor units.
- New workspaces made by admins start `trialing` (30 days, price book 1). Any real coach added before launch
  gets a trial starting at launch; the four existing workspaces are comped (Luis: partner, unlimited clients,
  no expiry; test workspaces: unlimited).
- One workspace per coach in the first version (normalised email unique per person).
- Seat rotation by removing and re-adding clients: accepted for the first version (section 13).
- Trial reminders are relative: 7 and 2 days before the trial ends, whatever its length.
- Pro or Studio bought during the trial: the trial ends and the paid period starts that day.
- Step 1 is database only; edge-function wiring comes in Step 4.
- Razorpay plan ids are filled in by an owner admin per environment (test and live differ), not hard-coded in a migration.
- The price-lock cut-off date is set before launch (not needed for Step 1).
