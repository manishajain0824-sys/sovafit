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

## Daily reconcile and "needs attention" (billing audit PR B)
- Cron `billing-reconcile` (04:47 daily) posts `{"task":"reconcile"}` to the same function with the same Vault secrets. It re-fetches paid subscriptions a day past their period end or 4 days past due. Razorpay halted/cancelled/completed: applied as a stored `reconcile_<sub>_<status>_<date>` event. Razorpay already charged again but we never heard: flagged `reconcile_period_behind` (look in the admin billing log; nothing is changed automatically).
- Admin Billing page, "Needs attention": events that died after 10 tries and flagged events of the last 30 days. Dead event: fix the cause, then clear it by hand (see above).
- Deploy order: migration, then the billing-retry function. Billing stays off, so the claim returns nothing.
