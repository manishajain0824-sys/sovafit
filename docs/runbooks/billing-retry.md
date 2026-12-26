# Billing event retry job

Every 5 minutes pg_cron runs `public.billing_retry_dispatch()` (migration 20261221300000), which posts to the `billing-retry`
Edge Function. The function asks the database for due webhook events (`claim_billing_events_for_retry`) and processes each
again with the same code as `billing-webhook`. Nothing runs while `app_config.billing_enabled` is false.

## One-time setup (owner-run, staging first; never paste the values in chat or a PR)
**Order matters on any project with billing on (staging): do steps 1-3 BEFORE the migration is deployed.** With billing on and the
Vault secrets missing, the dispatcher raises an error every 5 minutes in `cron.job_run_details` (harmless, but noisy).

1. Choose a long random string. Set it as the function secret `BILLING_RETRY_SECRET` (`supabase secrets set BILLING_RETRY_SECRET=...`).
2. Create two Vault secrets in the same database: `billing_retry_url` (the function URL, `.../functions/v1/billing-retry`)
   and `billing_retry_secret` (the same random string).
3. Deploy: `supabase functions deploy billing-retry` (JWT check is off in `config.toml`; the function checks the secret).

Without the Vault secrets and with billing on, each cron run fails loudly in `cron.job_run_details` (nothing else breaks).

## Behaviour
- Due = unfinished (`processed_at` null), fewer than 10 attempts, and `next_retry_at` passed, or never scheduled and 10+ minutes old.
- A claimed event is leased for 15 minutes so two runs never take the same one.
- The claim counts the attempt (so a crash cannot repeat an event forever); a failure sets the next try after 5, 10, 20 ... minutes, capped at 6 hours. After 10 attempts the event is left for the admin "needs attention" list.
- Free tier: at most 288 calls a day (about 9,000 a month) against the 500,000 Edge Function invocations free; pg_cron and pg_net are included.

## How long messages are kept
- `billing_events.payload` holds only what processing reads: `created_at` and the subscription, payment and dispute ids (`storedMessage` in `billing-webhook`). Everything else is fetched from Razorpay again. No card, bank, UPI, email, phone, address or notes. A new field that processing needs is added there first.
- Cron `billing-event-cleanup` (03:52 daily, at most 500 rows) empties the message 180 days after the event was finished; with an error or a flag, 180 days after an admin marked it handled. The row stays, so the same event sent again is still recognised. Never emptied: events that aren't finished (new, waiting, retrying or given up), and events with an error or a flag that nobody marked handled. Payments are not touched.
- Its switch, `app_config.billing_event_cleanup_enabled`, is **off**. Emptying can't be undone: only the product owner decides to turn it on. See first what the next run would empty, then switch on:
  ```sql
  select count(*), min(processed_at), max(processed_at) from public.billing_events
  where processed_at < now() - interval '180 days' and ((error is null and flag is null) or handled_at < now() - interval '180 days')
    and position('.' in event_type) > 0 and payload <> '{}'::jsonb;
  ```

## Daily reconcile and "needs attention" (billing audit PR B)
- Cron `billing-reconcile` (04:47 daily) posts `{"task":"reconcile"}` to the same function with the same Vault secrets. It re-fetches paid subscriptions a day past their period end or 4 days past due. Razorpay halted/cancelled/completed: applied as a stored `reconcile_<sub>_<status>_<date>` event. Razorpay already charged again but we never heard: flagged `reconcile_period_behind` (look in the admin billing log; nothing is changed automatically).
- The same run settles cancel requests left open for 15+ minutes (Razorpay's answer to `billing-cancel` was lost). It only reads Razorpay and never cancels. Ended there: the cancel is applied. Still there: the request is closed as failed, with the reason in `failed_reason`, and waiting charges are handled as normal renewals. Unknown status: it stays open, flagged `reconcile_cancel_unclear`; look at the subscription in the Razorpay dashboard.
- It also reads subscriptions that aren't proven ended and that nothing else checks (failed cancel, plan over, checkout never finished), 25 a day, the longest unread first. Ended there, by hand or expired: saved as ended. Otherwise nothing changes.
- Running plans are read about once a week, 25 a day at most (`claim_billing_running`), so a subscription ended in the Razorpay dashboard is found even when its message got lost.
- Every answer is saved in `private.billing_subscription_checks` (ended, there or not_found; the newest one only). A check without an answer keeps the last one, but ends a "not found" proof.
- Never turn `billing_cancel_enabled` off while coaches have paid plans: they could not cancel.
- Admin Billing log page, "Needs attention": `admin_billing_list` (next section). An event that died after 10 tries says "Ask a developer": fix the cause, then clear it by hand (see above).
- Deploy order: migration, then the billing-retry function. Billing stays off, so the claim returns nothing.

## The admin's list and the way out of a blocked deletion
- `admin_billing_list` (owner admins): what needs a person, one row each. With a workspace id: that coach only, for the Delete dialog.
- `admin_billing_mark_handled`: a flagged event or a held receipt, with a note. Nothing changes at Razorpay and nothing is sent. Like the other owner changes it asks for a 6-digit code from the last 10 minutes; so does `billing-check`. An event that was given up can't be marked: it was never applied, so fix it first.
- The function `billing-check` asks Razorpay about one subscription now. It only reads. Ended: saved through `billing_apply` like the daily check. "Not found" allows the deletion for one hour, and only when the same key could read the plan the subscription was made on, the checkout is over a day old, and nobody ever approved it. Checkouts from before `razorpay_plan_id` was saved can't be proven this way and stay blocked.
- Deploy order: migration 20261224244000, then billing-check, billing-checkout and billing-retry.

## Refunds, cancels and second subscriptions (billing audit PR D)
- **Second subscription** (two tabs, two tiers): the webhook cancels the extra one at Razorpay and flags the event `second_subscription_cancelled`, or `second_subscription_refund_due` when it already charged. Refund that payment in the Razorpay dashboard; the plan the coach already pays for stays.
- **Pro-rata yearly refund (M7)**: a partial refund changes nothing in the app. Until an admin action exists, do both by hand, in this order: cancel the subscription in Razorpay (the plan runs to the period end once billing PR A is deployed), then refund the amount. Nothing else is needed; the app follows the cancel.
- **Deleting a coach**: refused while any subscription we stored isn't proven ended, whatever the plan's status (comped too). The Delete coach window shows their ids, except of a running plan (`private.billing_unended_subscriptions(<workspace id>)` lists all). Cancel them in the Razorpay dashboard; the webhook saves it, or else the daily check does (once a day). Then delete.
- **A coach can't buy a new plan** (`old_plan_not_ended`): an approved subscription of theirs isn't proven ended. They cancel it, or you do in the Razorpay dashboard. `old_checkout_not_ended`: an earlier try nobody approved couldn't be ended at Razorpay; it expires by itself within 48 hours (Solo in a trial: when the trial ends).
- Only admin Delete coach has this check. Never delete a workspace with SQL or in the Supabase dashboard without looking in Razorpay first. While `billing_enabled` is off nothing is saved as ended, so a blocked workspace stays blocked.
- If the webhook dies between recording a second subscription's charge and cancelling it, nothing retries the cancel; it heals on the next charge (another refund). Watch the flagged list.
