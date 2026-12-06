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
