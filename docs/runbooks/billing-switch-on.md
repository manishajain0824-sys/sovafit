# Switching on client limits (coach billing step 4)

Two switches in `app_config` (one row), both off when step 4 ships:

| Switch | What it does |
|---|---|
| `billing_enforced` | Hard client limits: invites refused at the limit, clients over the limit paused, coaches can't change a paused client's training. Turning it on **rebalances every workspace at once** (pauses whoever is over the limit). |
| `billing_lock_min_build` | First iPhone build with the paused screen. Paused clients are locked out (no reads, no writes, no pushes, no messages) only while `billing_enforced` is on **and** `ios_min_build >= billing_lock_min_build`. Null = never locked out. |

Turning on `billing_enabled` or `billing_enforced` for the first time also starts a 30-day trial for every trialing
workspace that has no trial end yet.

## Order (do not skip a step)

1. **Phones first.** Release the iPhone build with the paused screen to everyone (TestFlight public group), wait until
   people have it, then raise `ios_min_build` to that build (docs/runbooks/staging.md, "Releasing a phone build").
   Set `billing_lock_min_build` to the same number. (While `billing_enforced` is off this changes nothing.)
2. **Dry run.** In the SQL editor (service role), see who *would* be paused:

   ```sql
   select workspace_name, status, client_limit, active_clients, open_invites, would_pause_names
   from public.billing_enforce_dry_run()
   where cardinality(would_pause) > 0;
   ```

   It changes nothing. Comped workspaces never pause. A trialing workspace without a trial end counts as a fresh
   15-client trial.
3. **Partners and test accounts.** Every workspace on the list that should not be limited gets comped or a custom limit
   first (admin site, owner-only, audited). Luis Bueno Coaching is comped (partner) by the step 1 backfill: check it is
   still `comped` and not on the list. Run the dry run again until only real over-limit coaches are left.
4. **Tell those coaches** (email, before switching): how many clients they have, their limit, that the most recently
   active clients stay active, that nothing is deleted, and that they can choose who stays active or upgrade.
5. **Switch on**, outside US-Eastern evenings:

   ```sql
   update public.app_config set billing_enforced = true;
   ```

   This one statement rebalances every workspace (one transaction). After that the hourly job
   (`call private.billing_rebalance_hourly()`, pg_cron `billing-rebalance`) catches trials and paid periods ending and
   invites expiring, one workspace per transaction.
6. **Check:** `select count(*) from public.paused_clients;` matches the dry run; the coach site shows the "clients are
   paused" banner to those coaches; a paused test client sees the paused screen.

## Rollback

`update public.app_config set billing_enforced = false;` Everything stops at once: nobody is refused, locked out or
limited, pause rows stay (and mean nothing) until it is switched on again. Nothing is deleted either way.

## Taking the first live payment (INR only; coach billing step 3)

USD is not launched: the six USD plans do not exist and `billing_tiers.razorpay_plan_id` stays empty for them, so a USD coach is refused ("unavailable"). `billing_usd_checkout` stays off.

Before: `billing-webhook`, `billing-checkout`, `billing-cancel`, `billing-check` and `billing-retry` deployed with `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (live `rzp_live_` pair) and `RAZORPAY_WEBHOOK_SECRET` set on production, and the webhook URL registered in the Razorpay LIVE dashboard (events: subscription.*, payment.*, invoice.*, refund.*, payment.dispute.*). The key-mode guard refuses a test key on production.

1. **Plan ids.** Check the live rows, then fill the six INR rows from `~/sovafit-ops/razorpay-live-plan-ids.md` (do not use the two marked UNUSED). Data-only, prod SQL editor, one transaction:
   ```sql
   select code, market, interval, amount_minor, price_book, razorpay_plan_id, active from public.billing_tiers where market = 'inr' order by code, interval;
   update public.billing_tiers set razorpay_plan_id = '<plan id>' where code = '<solo|pro|studio>' and market = 'inr' and interval = '<month|year>' and price_book = 1;  -- x6
   ```
   Amounts must read 149900 / 199900 / 249900 (month) and 1499000 / 1999000 / 2499000 (year) paise.
2. **Switch billing on** for the one test workspace first if possible; otherwise `update public.app_config set billing_enabled = true;` (this also starts the 30-day trial for trialing workspaces: see above).
3. **Pay.** Sign in on the coach site as an owner of a test workspace (India market, two-step on), Settings → Subscription → Choose Solo, monthly, pay the ₹1,499 with a real card or UPI. Use a workspace that is not trialing (status `free`): a trialing Solo gets a deferred start (the first full charge happens at the trial end), so Razorpay charges only a small authorisation now and the status stays `trialing` until then.
4. **Check** (SQL editor): `select status, tier_code, interval, razorpay_subscription_id, current_period_end from public.workspace_billing where workspace_id = '<id>';` is `active` / `solo` within a minute (the webhook sets it, never the browser). The Razorpay dashboard shows the payment and the webhook delivery as 200. `select event_type, processed_at, error, attempts from public.billing_events order by received_at desc limit 5;` shows `processed_at` set and `error` empty.
5. **Roll back the test.** Cancel the subscription in the Razorpay dashboard (there is no cancel button in the app yet), or refund there (a refund ends the paid plan through the webhook). If anything is wrong: `update public.app_config set billing_enabled = false;`.
