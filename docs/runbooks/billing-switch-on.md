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

## Taking the first live payment (INR only)

USD is not launched: the six USD plans do not exist and `billing_tiers.razorpay_plan_id` stays empty for them, so a USD
coach is refused ("unavailable"). `billing_usd_checkout` stays off.

### The switches (`app_config`, all off)

| Switch | What it does |
|---|---|
| `billing_enabled` | Everything. While off the Subscription page is 404 and messages from Razorpay are stored but not applied. Turning it on starts the 30-day trials (see the top of this file). |
| `billing_cancel_enabled` | Cancel plan and Stop the payments. |
| `billing_checkout_enabled` | New purchases. The database refuses it while `billing_cancel_enabled` is off. |
| `billing_emails_enabled` | Our receipt, cancelled and yearly reminder emails. |
| `billing_invoices_live` | Real invoice numbers. On after the accountant's yes and **before buying**: a payment that comes in while it is off gets a TST test number for good. |
| `billing_event_cleanup_enabled` | Empties old Razorpay messages for good. Its own decision, not needed for payments (billing-retry.md). |

**Once anyone has paid, never turn `billing_enabled` or `billing_cancel_enabled` off.** Coaches could then not cancel while
Razorpay keeps charging, and no payment or end would be saved. To stop selling, turn off `billing_checkout_enabled` only.

### Before the first switch

Every line needs a yes with its proof. One missing line: do not switch on.

1. **Razorpay test mode on staging** passed. At least: pay, renew, cancel (a new, an approved and a failed-for-good
   subscription), cancel in the dashboard, a checkout nobody approves, a full and a partial refund, a lost dispute, the same
   message twice and in the wrong order, "not found" for a subscription of another account, and deleting the coach after each end.
2. **Two at the same moment**: two tabs buying, a cancel during a webhook, the daily job during a checkout.
3. **Words**: the lawyer approved the renewal sentence, and a migration added it to `billing_consent_versions`. It must contain
   exactly `{plan}`, `{period}` and `{price}`. Until then every checkout is refused:
   ```sql
   select id, sentence, created_at from public.billing_consent_versions order by created_at desc, id desc limit 1;
   ```
4. **Emails**: `billing_emails_enabled` only fills the queue. The function that sends it does not exist yet, so leave it off
   until that function is live and tested. The page promises an email 7 days before a yearly renewal: no checkout before then.
   Razorpay's own emails must be settled first, or coaches get everything twice.
5. **Tax**: the accountant approved invoices and refunds. Then set our own state (it decides CGST and SGST, or IGST) and turn
   real invoice numbers on:
   ```sql
   update public.app_config set supplier_state_code = '<our two-digit GST state code>', billing_invoices_live = true;
   ```
6. **The privacy page** says what billing keeps and for how long.
7. **Deployed**, in this order: migrations, the functions `billing-webhook`, `billing-cancel`, `billing-check`, `billing-checkout`
   and `billing-retry`, the coach website, the admin site.
8. **Secrets** on production: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (the live `rzp_live_` pair; a test key is refused),
   `RAZORPAY_WEBHOOK_SECRET`, and the retry job's function and Vault secrets (billing-retry.md). The owner sets them; never paste
   them in a chat or a PR. The webhook URL is registered in the Razorpay LIVE dashboard with the events subscription.\*,
   payment.\*, invoice.\*, refund.\* and payment.dispute.\*.
9. **The first-payment check is live** (migration 20261224242000 or its later number, the function `billing-checkout` and the
   coach website of the same release): the server refuses a checkout when what the coach pays today is not what the page
   showed. No buying before that.
10. **The product owner's yes for each switch**, on the day.

### Switching on

One switch at a time, each with its check. Stop at the first one that is not as described.

1. **Plan ids.** Check the live rows, then fill the six INR rows from the owner's private list (not the two marked UNUSED). Data
   only, one transaction:
   ```sql
   select code, market, interval, amount_minor, price_book, razorpay_plan_id, active from public.billing_tiers where market = 'inr' order by code, interval;
   update public.billing_tiers set razorpay_plan_id = '<plan id>' where code = '<solo|pro|studio>' and market = 'inr' and interval = '<month|year>' and price_book = 1;  -- x6
   ```
   Amounts must read 149900 / 199900 / 249900 (month) and 1499000 / 1999000 / 2499000 (year) paise.
2. **Billing**, for everybody at once (there is no switch per workspace):
   ```sql
   update public.app_config set billing_enabled = true;
   ```
   Check: a coach's Subscription page opens and offers nothing to buy. Within 5 minutes the retry job runs without an error:
   ```sql
   select j.jobname, d.status, d.return_message, d.start_time from cron.job_run_details d join cron.job j using (jobid)
   where j.jobname = 'billing-event-retry' order by d.start_time desc limit 3;
   ```
3. **Cancelling, before anyone can buy:** `update public.app_config set billing_cancel_enabled = true;`
4. **Emails**, once line 4 above is done: `update public.app_config set billing_emails_enabled = true;`
5. **The admin list**: the admin site's Billing page opens for an owner admin and "Needs attention" is empty.
6. **Ready for real money:** `select * from public.billing_live_readiness();` returns no row. Each row is something to settle first.
7. **Buying:** `update public.app_config set billing_checkout_enabled = true;` An error here means cancelling is still off.

### The first payment

1. Sign in on the coach site as the owner of a test workspace (India, two-step on), Settings → Subscription, choose Solo,
   monthly, tick the box and pay ₹1,499 with a real card or UPI. Use a workspace that is not trialing (status `free`): in a
   trial the first full charge waits until the trial ends, so only a small authorisation is charged now.
2. Within a minute this reads `active` / `solo` (the webhook sets it, never the browser):
   ```sql
   select status, tier_code, interval, razorpay_subscription_id, current_period_end from public.workspace_billing where workspace_id = '<id>';
   select event_type, processed_at, error, flag, attempts from public.billing_events order by received_at desc limit 5;
   select consent_version, tier_code, interval, amount_minor, agreed_at from public.billing_renewal_consents order by agreed_at desc limit 1;
   ```
   `processed_at` is set, `error` and `flag` are empty, the agreement is saved with the price paid, and the Razorpay dashboard
   shows the delivery as 200.
3. **Cancel it on the Subscription page**, not in the dashboard. The page says when the payments stopped and until when the plan
   runs, and the Razorpay dashboard says cancelled. Then refund the payment in the dashboard.
4. The next day: "Needs attention" on the admin site has no row for this workspace that nobody can explain.

### If something is wrong

- Stop selling first: `update public.app_config set billing_checkout_enabled = false;` Leave the other switches on.
- `billing_enabled` may go off only while nobody can still be charged. Both must be 0 (the second also counts a checkout
  nobody finished; wait until it has expired):
  ```sql
  select (select count(*) from public.billing_payments) as payments,
    (select count(*) from public.workspaces w, private.billing_unended_subscriptions(w.id)) as may_still_charge;
  ```
  Payments that were all refunded and whose subscriptions all ended are fine too.
- A payment that has to go back: refund it in the Razorpay dashboard. A full refund of the current payment ends the plan.
- What needs a person is on the admin site under Billing, "Needs attention", with what to do.
