# Environments runbook (production and staging)

(Was `staging.md`. Until the split the one project called "staging" was in fact production; see "History" below.)

Two separate setups. **Production** is what Luis and his clients use. **Staging** is a test copy with made-up data
only: every merge lands there first, and the owner promotes the same commit to production. Both are on the Supabase
**free** plan (owner decision, 29 Nov 2026): production stays the current project, staging is a new free project in
its own free organization. Backups: the private `sovafit-backup` repo (nightly encrypted dump + Storage); both
production is kept awake by its keep-alive workflow; staging by `.github/workflows/staging-keepalive.yml`
(one read a day).

| | Production | Staging |
|---|---|---|
| Supabase | `vfjnnofocxbpnhwpvkva` (named `sovafit-production`; renamed from `caltracker-staging` on 2026-12-18, ref unchanged), org `Sovafit`, free | `sovafit-staging` (new ref), org `Sovafit Staging`, free |
| Coach site | https://coach.sovafit.app | https://test.sovafit.app |
| Old coach host | https://staging.sovafit.app: **a production address**. It 301s to coach, except `/invite/*`, the apple-app-site-association file and public files (iPhone builds before 18 and old invite emails use it). Stays on the production Worker until no build < 18 is active | none |
| Apex | https://sovafit.app (privacy, terms, the app-link host) | none |
| Admin | https://admin.sovafit.app | https://test-admin.sovafit.app (optional, `STAGING_DEPLOY_ADMIN=true`) |
| Web Worker | `caltracker-web-staging` (keeps its old name), `apps/web/wrangler.jsonc` | `sovafit-web-staging`, `apps/web/wrangler.staging.jsonc` |
| Admin Worker | `caltracker-admin`, `apps/admin/wrangler.jsonc` | `sovafit-admin-staging`, `apps/admin/wrangler.staging.jsonc` |
| GitHub Environment | `production` (branch `main` only; no required reviewer, see "Who approves production") | `staging` (branch `main`) |
| Deploy | `deploy-production.yml`: manual, started only after the independent approver agent says APPROVE; promotes a commit that passed staging | `deploy-staging.yml`: automatic after green CI on `main` |
| Seeds (`import-exercises`, `provision-coach`) | never (real coaches are added on the admin site) | `deploy-staging.yml` only |
| iPhone | `app.sovafit.client` (was `app.caltracker.client` until the Apple team move, docs/runbooks/apple-team-move.md), built with `pnpm --filter mobile env:production`; EAS profile/channel `production` | Debug builds and Release builds on channel `staging` with `env:staging` (a Release build must use its channel's database); EAS profile/channel `staging` (simulator only) |
| Email (Resend) | production key | separate staging key, sender "Sovafit Test" |
| Analytics (PostHog) | project 719335 | off |
| Passkey RP ID | `sovafit.app` | `test.sovafit.app` |

`scripts/wrangler-targets.ts` (run by every deploy and by `pnpm check`) fails if the staging Worker configs ever share
a name or host with production, or if production's routes change.

## Pipelines

- `.github/workflows/_deploy.yml`: the shared steps (escalation flags, gate, build, cookie check, link, record the live
  Worker versions, backup check (production), migration dry run + destructive lint, migrations, function secrets,
  functions, Worker secrets, web, admin, smoke, automatic Worker rollback on a failed smoke test, mark the commit). See
  "Deploy safety checks" below. Called by:
- `.github/workflows/deploy-staging.yml`: target `staging`, after CI passes on a push to `main` (or Run workflow from
  `main`). Also the seed job.
- `.github/workflows/staging-fixtures.yml`: tops up the staging test data after each staging deploy and daily (see
  "Test fixtures" below).
- `.github/workflows/deploy-production.yml`: target `production`, Run workflow only. A first job (no secrets) picks the
  commit (default: the newest on `main` with the commit status `deploy/staging = success`) and refuses one that is not
  on `main` or has not passed staging (input `allow_unstaged` overrides that, for the very first run or an emergency).
  Then the deploy job runs in the `production` Environment (secrets, `main` only).

### Who approves production

The `production` Environment has **no required reviewer** on purpose (owner's decision, 30 Nov). Before each
Deploy production run, a fresh, independent AI approver agent gets the release inputs (commit range, CI on the
exact sha, review records, migration SQL, switches, rollback versions) and answers APPROVE, BLOCK or
ESCALATE-TO-OWNER. The run is started only on APPROVE. The owner is asked first, with a short plain summary,
whenever a release involves money (billing, paid services), deleting or rewriting stored data, anything that can
lock users or coaches out, security or legal changes, or any escalation flag below (`allow_unstaged`,
`skip_migrations`, `allow_destructive`). GitHub does not enforce this approval yet (audit 2026-11-30, fix 4).

Every deploy job starts with a **fail-safe gate**, before checkout:
- production refuses unless `PROD_SUPABASE_PROJECT_REF` is `vfjnnofocxbpnhwpvkva`, the URL is that project's, and the
  publishable and secret keys are accepted by it;
- staging refuses if its ref or URL is `vfjnnofocxbpnhwpvkva`, if it can see any `PROD_*` secret, or if its keys don't
  belong to its project; it **stands down without failing** while `STAGING_SUPABASE_ACCESS_TOKEN` is not set (the new
  project isn't wired up yet);
- the seed job refuses the production ref too.

Migrations reach staging on every merge and production only when that commit is promoted, so production can lag by
hours or days: **migrations must be expand-then-contract** (add a column, ship the code that uses it, drop the old one
in a later release). Never rename or drop something the currently deployed production code still uses.

Inside a job each secret is set only on the steps that use it, never at job level, so `pnpm install` and the builds
never see the Supabase management token, the database password or the secret key. The repo is public: Environment
secrets never reach fork PRs, `workflow_dispatch` needs write access, and production is only started after the approver agent's APPROVE.

## Secrets (names only)

Production names start with `PROD_`, staging with `STAGING_`, so a job can never pick up the other one's values by
accident. **Never create `PROD_*` repository secrets** (staging would see them; its gate fails if it does). After the
cut-over, delete the repository-level Supabase/Resend/PostHog/smoke copies (list below), so only Environments hold
them.

| Secret | `production` Environment | `staging` Environment | Notes |
|---|---|---|---|
| Supabase project ref | `PROD_SUPABASE_PROJECT_REF` = `vfjnnofocxbpnhwpvkva` | `STAGING_SUPABASE_PROJECT_REF` (new ref) | the gate checks both |
| Supabase URL | `PROD_SUPABASE_URL` | `STAGING_SUPABASE_URL` | must be `https://<ref>.supabase.co` |
| Publishable key | `PROD_SUPABASE_PUBLISHABLE_KEY` | `STAGING_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…`, public by design |
| Secret key | `PROD_SUPABASE_SECRET_KEY` | `STAGING_SUPABASE_SECRET_KEY` | `sb_secret_…`; copied to the web and admin Worker secret `SUPABASE_SECRET_KEY`; seed job (staging) |
| Database password | `PROD_SUPABASE_DB_PASSWORD` | `STAGING_SUPABASE_DB_PASSWORD` | `supabase link` / `db push` |
| Management token | `PROD_SUPABASE_ACCESS_TOKEN` | `STAGING_SUPABASE_ACCESS_TOKEN` | a **scoped** personal access token for that one project. Staging stands down while its token is unset |
| Resend | `PROD_RESEND_API_KEY` | `STAGING_RESEND_API_KEY` | separate keys; Edge Function secret `RESEND_API_KEY` |
| PostHog project key | `PROD_POSTHOG_KEY` | none (analytics off) | web build, web Worker + Edge Function `POSTHOG_SERVER_KEY` |
| PostHog personal key / project id | `PROD_POSTHOG_PERSONAL_API_KEY`, `PROD_POSTHOG_PROJECT_ID` | none | `delete-account` erases PostHog data |
| Smoke coach | `PROD_SMOKE_COACH_EMAIL`, `PROD_SMOKE_COACH_PASSWORD`, `PROD_SMOKE_COACH_TOTP_SECRET` | `STAGING_SMOKE_COACH_EMAIL`, `STAGING_SMOKE_COACH_PASSWORD`, `STAGING_SMOKE_COACH_TOTP_SECRET` | a dedicated test coach in each project |
| Cloudflare | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (+ optional `CF_WORKERS_SCRIPTS_API_TOKEN`) | same names | same Cloudflare account; repository-level is fine |
| Apple Team IDs | `APPLE_TEAM_ID` (old team, old app), `APPLE_TEAM_ID_NEW` (new team 2FLKGUL793) | not used | production AASA lists each one set; the iPhone build workflow signs with `APPLE_TEAM_ID_NEW` (docs/runbooks/apple-team-move.md) |
| Internal analytics emails | `ANALYTICS_INTERNAL_EMAILS` (optional) | not used | |
| Backup status (read-only) | `BACKUP_STATUS_TOKEN` (optional, recommended) | not used | lets the deploy read `sovafit-backup`'s Actions runs; see "Backup freshness check" |

| Variable (not secret) | Where | Meaning |
|---|---|---|
| `WEB_SKEW_PROTECTION` | repository | `true` turns on skew protection for both web Workers |
| `STAGING_DEPLOY_ADMIN` | `staging` Environment | `true` deploys the staging admin site (`test-admin.sovafit.app`) |

Legacy names no longer read by any workflow (delete after the cut-over): `STAGING_SUPABASE_ANON_KEY`,
`STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_POSTHOG_KEY`, `SUPABASE_ACCESS_TOKEN`, `RESEND_API_KEY`,
`POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID` (their production values move to the `PROD_*` names above).

Hand-set Worker secrets (survive deploys; set once with `wrangler secret put --name <worker>`, piped, never printed):
web `TRUSTED_DEVICE_SECRET`, `RECOVERY_CODE_PEPPER`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, and on production
only the marketing site's `MARKETING_PREVIEW_TOKEN`, `SITE_FORM_IP_SALT` (optional `MARKETING_SITE_PUBLIC`,
`SITE_FORM_FROM_EMAIL`; docs/runbooks/public-site.md); admin `TURNSTILE_*`
(+ `POSTHOG_PERSONAL_KEY`, `POSTHOG_PROJECT_ID` on production only). Staging gets **new random** values and its own
Turnstile widget ("Sovafit test": `test.sovafit.app`, `test-admin.sovafit.app`), never production's.
The marketing site is served only on the apex `sovafit.app`, which is a production-only route
(`scripts/wrangler-targets.ts` refuses it in the staging config), so the staging Worker needs no marketing secrets.
If it is ever previewed on staging, give the staging Worker its own random `MARKETING_PREVIEW_TOKEN` and
`SITE_FORM_IP_SALT` and the staging Resend key as `RESEND_API_KEY`, never production's. Deploy production sets the
production web Worker's `RESEND_API_KEY` from `PROD_RESEND_API_KEY` (the same key as the Edge Functions) and never
touches the other marketing secrets. The deploy warns
when the web ones are missing and fails when the admin ones are.

Smoke coach secrets are required on automatic staging runs and on every production run; a manual staging run may go
without them (it warns and runs the signed-out checks). The TOTP secret is optional everywhere (without it the
signed-in checks skip with a warning). No test report is uploaded: the repo is public, and Playwright's failure
snapshots show what was typed into the sign-in form. Traces and screenshots are off in `playwright.staging.config.ts`
for the same reason.

## Promote to production

1. Merge as usual. Deploy staging runs by itself and, when its smoke test passes, marks the commit
   `deploy/staging = success` (visible next to the commit on GitHub).
2. Try the change on https://test.sovafit.app.
3. GitHub -> Actions -> **Deploy production** -> Run workflow (branch `main`, leave `sha` empty for the newest commit
   that passed staging).
4. The run waits for review: **Review deployments -> production -> Approve and deploy**. It builds, applies the
   migrations to production, deploys functions, the coach site and the admin site, smoke tests
   https://coach.sovafit.app and marks the commit `deploy/production = success`.

Roll back production: re-run Deploy production with the previous good `sha`; if that commit's migrations are older
than production's, tick `skip_migrations` (code only; forward-fix the database with a new migration). Cloudflare ->
Workers -> `caltracker-web-staging` / `caltracker-admin` -> Deployments also has one-click rollback.

## Deploy safety checks

All in `_deploy.yml`, in this order; the first five happen before anything changes.

1. **Escalation flags.** `allow_unstaged`, `skip_migrations` and `allow_destructive` are printed at the top of the run
   summary as **ESCALATION** (plus a warning annotation each). Deploy production shows them in its first job too, so
   they are on the run page from the start. Each one needs the owner's explicit yes before the run is started.
2. **Rollback targets.** After the gate and checkout: the commit being deployed, the last commit marked
   `deploy/<target>` on `main`, and the version now live on the web and admin Workers (`wrangler deployments status
   --json`) go to the summary (with the `wrangler rollback` commands) and to the artifact `rollback-targets-<target>`
   (`rollback-targets.json`, kept 90 days). "No deployments yet" and "can't read" are told apart; production stops on
   either.
3. **Migration dry run (unless `skip_migrations`).** `supabase db push --include-all --dry-run` lists the pending
   migrations in the summary. It fails closed: no files listed without "Remote database is up to date", or files
   listed without "Would push these migrations", stops the deploy.
4. **Destructive lint (unless `skip_migrations`).** `scripts/migration-lint.ts` checks the pending files for DROP
   TABLE / COLUMN / SCHEMA / FUNCTION, DROP TYPE / DOMAIN / EXTENSION … CASCADE, TRUNCATE, DELETE FROM, UPDATE of a
   table that existed before the migration, ALTER COLUMN … TYPE, RENAME, and NOT NULL on an existing column (SET NOT
   NULL, or ADD COLUMN … NOT NULL without a DEFAULT). A table only counts as new if this file creates it and no earlier
   migration did (`create table if not exists` on an old table does not make its rows new). Function bodies, comments
   and strings (E'…' included) are ignored; DO blocks are checked. A function dropped and re-created in the same file
   is a **warning** (read it; it never stops a deploy). Every other finding **stops production** unless Deploy
   production is run with `allow_destructive` ticked (owner decision, after reading each statement and checking the
   backup); staging only warns. Run it locally on a file:
   `pnpm --filter @caltracker/scripts exec tsx migration-lint.ts ../supabase/migrations/<file>.sql`.
5. **Backup freshness (production, only when migrations are pending).** The newest successful `nightly-backup` run in
   `sovafit-backup` must have started less than 26 h ago, or the deploy stops: run nightly-backup by hand there, wait
   for it to pass, re-run the deploy. Without `BACKUP_STATUS_TOKEN` it warns and carries on; with the token set, any
   failure to read stops the deploy (see below).
   **Deploy target guard (before building).** `scripts/deploy-target.ts plan` (run from the workflow's own commit,
   so rollbacks to older commits are checked too) fails the run unless the target, the Worker names, the package
   script suffix, the wrangler config each `cf:build`/`cf:deploy` script uses, that config's `name` and its hosts (none of the other environment's), and the URLs the smoke checks all
   agree: production = `wrangler.jsonc`, `caltracker-web-staging` (coach.) + `caltracker-admin` (admin.); staging =
   `wrangler.staging.jsonc`, `sovafit-web-staging` (test.) + `sovafit-admin-staging` (test-admin.). Added after Deploy
   production run 46358063763 deployed production to the staging Workers (`cond && '' || x` is always `x` in GitHub
   expressions; never write it). The built Workers, run locally, must also answer `X-Sovafit-Build: <target>:<commit>`.
   **After the deploy:** the version id each deploy step printed (for its own Worker, or the step fails) must be the one
   `wrangler deployments status` shows at 100%, and the smoke step first waits for `coach.`/`admin.` (or `test.`/
   `test-admin.`) `/sign-in` to answer `X-Sovafit-Build: <target>:<this commit>` (the target too: staging already serves the commit production promotes). Either failing rolls the Workers back.
6. **Automatic rollback.** If the run fails or is cancelled after a Worker changed (its secrets step or deploy step
   ran, smoke test included), each changed Worker still differing from step 2 is rolled back
   (`wrangler rollback <version> --yes`) and the run fails with a "Deploy failed, Workers rolled back" error.
   **Exception:** if migrations were applied with `allow_destructive` ticked, nothing is rolled back (the old code may
   not work on the new schema); the run fails and the summary has the commands for a person to decide.
   `wrangler rollback` (4.157) takes the version id as its argument and is non-interactive in CI (its prompts take the
   fallback "yes"). It does **not** restore old Worker secret values: the old version runs with the current secrets.
   **Never rolled back automatically:** database migrations, Edge Functions and Edge Function secrets. The summary
   lists the applied migrations, the manual steps (check the old code works on the new schema, fix forward with a new
   migration, `skip_migrations` for code-only re-deploys meanwhile, restore from `sovafit-backup` only if data was
   damaged), and the commands to redeploy the Edge Functions of the last good commit:
   `git switch --detach <last good sha> && pnpm install --frozen-lockfile && SUPABASE_ACCESS_TOKEN=… pnpm functions:deploy --project-ref <ref>`
   (or re-run the deploy with that `sha` and `skip_migrations`).

### Backup freshness check

`github.token` can only read this repo, and `sovafit-backup` is private, so the check needs its own read-only token.
Until it exists every production run with pending migrations shows "Backup freshness NOT checked" and the approver
checks by hand (`gh run list -R manishajain0824-sys/sovafit-backup --workflow nightly-backup.yml -L 3`). Once it is
set, an expired or under-scoped token stops the deploy instead of being skipped. To grant access (owner, once; renew
before it expires):

1. GitHub -> Settings -> Developer settings -> Personal access tokens -> **Fine-grained tokens** -> Generate new token.
   Resource owner `manishajain0824-sys`; Repository access: **Only select repositories** -> `sovafit-backup`;
   Permissions -> Repository -> **Actions: Read-only** (Metadata: Read-only is added by itself). Nothing else.
2. In this repo: Settings -> Environments -> `production` -> Add environment secret `BACKUP_STATUS_TOKEN` = that token.
3. The next Deploy production summary with pending migrations shows "Backup: latest successful `nightly-backup` run
   started …".

## History
Before 29 Nov 2026 `deploy-staging.yml` deployed every merge straight to the only project (`vfjnnofocxbpnhwpvkva`)
and Workers, with `STAGING_*` secrets holding **production** values. The cut-over to the split is
`~/sovafit-ops/prod-staging-cutover.md` (owner's ops folder). Sections below that say "staging" without a host were
written for that one project: for one-time project setup (auth, SMTP, templates, Vault, push) do them **once per
project**, with that project's own values.

## One-time project setup (once per project)

Values below are production's; for the staging project use its own: Site URL `https://test.sovafit.app`, redirect
URLs `https://test.sovafit.app/**`, passkey RP ID `test.sovafit.app`, the staging Resend key with sender name
`Sovafit Test`, new random Vault/function secrets, `APNS_ENV=sandbox` (Debug builds), no PostHog, legacy JWT keys off.

1. Add the secrets above to that project's Environment (the smoke ones after the first deploy, see "Create the smoke coach").
2. Supabase Dashboard -> Authentication -> URL Configuration:
   - Site URL: `https://coach.sovafit.app`
   - Redirect URLs: `https://coach.sovafit.app/**` and `caltracker://**` (keep `https://staging.sovafit.app/**` for 7 days after the cut-over, for emails already sent; keep `https://staging.caltracker.app/**` until 7 Jan 2027, while the old site still runs)
3. Supabase Dashboard -> Authentication -> SMTP (custom SMTP, so confirmation emails reach real inboxes; the built-in service is heavily rate-limited):
   - Host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key
   - Sender email `invites@sovafit.app`, sender name `CalTracker`
   - This is done by hand in the dashboard, it is not automated.
4. Supabase Dashboard -> Authentication -> Email Templates. The invite link must go through the web app, which verifies the token and lets the new coach set a password. Without this, invited coaches cannot get in.
   - **Invite user**: set the message body to the contents of `supabase/templates/invite.html`. The link is `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/set-password`.
   - **Reset password** (recommended): the same with `supabase/templates/recovery.html`, link `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/set-password`.
   - **Magic link** (the coach's one-time code, `docs/runbooks/coach-signin-security.md`): `supabase/templates/magic-link.html`, subject `Your Sovafit code`.
   - Local development applies these files automatically through `supabase/config.toml`; the hosted project does not read them, so paste them by hand. **Re-paste all three whenever a file in `supabase/templates/` changes** (the deploy does not carry them; e.g. the owl logo header, 2026-11-28). Paste the whole file: it starts with the logo table. Check `Site URL` (step 2) is `https://coach.sovafit.app`, because the link is built from it.
   - The link only shows a **Continue** button; the one-time token is spent when the coach presses it. Email scanners (Outlook Safe Links and similar) open links but do not click, so they can no longer use the link up. The link format in the templates did not change.
5. Supabase Dashboard -> Authentication -> Providers (Email) / Policies: set **Minimum password length** to **10**. Local config already says 10 (`minimum_password_length` in `supabase/config.toml`); the hosted project does not read it. The web and mobile apps also require 10 for new passwords (existing shorter passwords still sign in).
6. Cloudflare: `sovafit.app` must be an active zone on the account the API token belongs to. The first deploy creates the `staging.sovafit.app` and `coach.sovafit.app` DNS records and certificate automatically (custom domain in `apps/web/wrangler.jsonc`).
7. **Sticker catch-up job** (once per project, staging and production each with their own value). Every 15 minutes the database awards stickers for finished workouts the phone never reported, by calling the `award-workout` Edge Function with a shared secret. Until these are set, every run of the job fails (shown in `cron.job_run_details`) and only the phone's own call awards stickers.
   - Make a long random secret on your computer, for example `openssl rand -hex 32`. Do not paste it into chat, files or GitHub.
   - Give it to the function: `supabase secrets set --project-ref <ref> AWARD_WORKOUT_SECRET=<secret>`. (Deploys do not overwrite it: the workflow only sets the invite secrets.)
   - Store the same secret, and the function URL, in Vault. Supabase Dashboard -> SQL Editor, run:
     ```sql
     select vault.create_secret('<secret>', 'award_workout_secret', 'Shared secret the catch-up job sends to award-workout');
     select vault.create_secret('https://<ref>.supabase.co/functions/v1/award-workout', 'award_workout_url', 'award-workout URL for the catch-up job');
     ```
   - Rotate: `supabase secrets set` the new value, then in the SQL Editor `select vault.update_secret(id, '<new secret>') from vault.secrets where name = 'award_workout_secret';`. Calls made between the two steps are refused and retried 15 minutes later.
   - Check the runs: `select status, return_message, start_time from cron.job_run_details where command like '%award_catchup%' order by start_time desc limit 5;`
   - Check the function's answers: `select status_code, content, created from net._http_response order by created desc limit 20;` (200 = awarded; 401 = the two secrets differ; 403 = a removed client's workout). pg_net keeps these for about 6 hours.
   - A workout the job could not award is tried at most 8 times: `select * from public.award_catchup_attempts where attempts >= 8;` lists the ones it gave up on.
8. **Client push notifications** (once per project; spec `docs/superpowers/specs/2026-11-09-client-push-notifications-design.md`). The `send-push` Edge Function sends straight to Apple (APNs). pg_cron calls it every minute (`push-send`) and every 15 minutes (`push-reminders`, the daily workout reminder); every hour `push-cleanup` deletes finished notifications older than 30 days. Until the Vault secrets exist every run fails (shown in `cron.job_run_details`); until the APNs secrets exist the function answers 503 and the notifications wait in `push_outbox` (sent once the key is in; "Today's workout changed" and the daily reminder are dropped once their day has passed).
   - **Apple Push key** (once, shared by staging and production): Apple Developer -> Certificates, Identifiers & Profiles -> **Keys -> +** -> name it, tick **Apple Push Notifications service (APNs)** -> Continue -> Register -> **Download** the `.p8` (Apple lets you download it only once; keep it somewhere safe, never in the repo or chat). Note the **Key ID** shown next to it.
   - Give the function its secrets (from a terminal; the key file is read straight from disk so it never appears on screen):
     ```sh
     supabase secrets set --project-ref <ref> APNS_KEY_P8="$(cat /path/to/AuthKey_<KEYID>.p8)" APNS_KEY_ID=<KEYID> \
       APNS_TEAM_ID=ABCDE12345 APNS_TOPIC=app.sovafit.client APNS_ENV=production
     supabase secrets set --project-ref <ref> SEND_PUSH_SECRET=<secret>   # make it with: openssl rand -hex 32
     ```
     `APNS_ENV=production` because the phone is tested with **TestFlight builds** (they get production tokens). A locally built Debug app gets *sandbox* tokens: Apple rejects them with `BadDeviceToken` on a production sender and the function deletes that device row, logging `APNs (production) rejected device token …: BadDeviceToken` (Supabase Dashboard -> Edge Functions -> send-push -> Logs). To test a Debug build, use a separate project with `APNS_ENV=sandbox`. Deploys do not overwrite these secrets.
   - Store the same `SEND_PUSH_SECRET`, and the function URL, in Vault. Supabase Dashboard -> SQL Editor, run:
     ```sql
     select vault.create_secret('<secret>', 'send_push_secret', 'Shared secret the push cron jobs send to send-push');
     select vault.create_secret('https://<ref>.supabase.co/functions/v1/send-push', 'send_push_url', 'send-push URL for the push cron jobs');
     ```
   - The app needs the Push Notifications capability: build with the paid team (the entitlement is no longer stripped) and test with a TestFlight build.
   - Check the runs: `select status, return_message, start_time from cron.job_run_details where command like '%push_dispatch%' order by start_time desc limit 5;` and the answers: `select status_code, content, created from net._http_response order by created desc limit 20;` (200 `{"sent":…}` = fine; 401 = the two secrets differ; 503 = APNs secrets missing).
   - What happened to a client's notifications: `select type, outcome, title, body, attempts, last_error, not_before, sent_at from public.push_outbox where user_id = '<client id>' order by created_at desc limit 20;` (`outcome`: sent, disabled = switched off, no_device = no registered iPhone, expired = a day-bound one quiet hours pushed to the next day, failed = 5 tries; no outcome yet = waiting, e.g. quiet hours). Devices: `select user_id, app_version, updated_at from public.push_devices;`
   - Rotate the shared secret like the award one: `supabase secrets set SEND_PUSH_SECRET=…`, then `select vault.update_secret(id, '<new secret>') from vault.secrets where name = 'send_push_secret';`. Rotate the Apple key: make a new key, set `APNS_KEY_P8` and `APNS_KEY_ID`, then revoke the old key in Apple Developer.
   - **Android push (FCM HTTP v1)**: `send-push` sends to Android phones with a Google service-account key, in the function secret `FCM_SERVICE_ACCOUNT_JSON`. Without it Android devices are skipped (logged as a warning; a client with only an Android phone ends `no_device`) and iPhones are unaffected. A key that is set but broken (not JSON, missing fields) or refused by Google makes Android notifications retry (they end `failed` after 5 tries) and the run answers **502**, which error reporting picks up.
     1. Make the key (Firebase project `sovafit-31d87`). Quick way: Firebase console -> Project settings -> **Service accounts** -> **Generate new private key** -> a JSON file downloads (keep it out of the repo and chat). Narrower, preferred (Android plan, Phase B): Google Cloud console -> IAM -> Service accounts -> create `send-push-fcm` with only the **Firebase Cloud Messaging API Admin** role -> Keys -> Add key -> JSON.
     2. Put the file's contents in GitHub: Settings -> Environments -> `staging` (and then `production`) -> Add secret `FCM_SERVICE_ACCOUNT_JSON`, pasting the whole JSON. The deploy workflow (`_deploy.yml`, "Set Edge Function secrets") runs `supabase secrets set FCM_SERVICE_ACCOUNT_JSON=…` for that project on every deploy, masked, never printed. An empty or missing secret leaves the function's value alone.
     3. Or by hand, from a terminal: `supabase secrets set --project-ref <ref> FCM_SERVICE_ACCOUNT_JSON="$(jq -c . /path/to/key.json)"`.
     4. Delete the downloaded file. Rotate yearly or on any suspicion: new key, update the GitHub secret, deploy staging, send a test push, deploy production, then delete the old key (Firebase / Google Cloud -> Service accounts -> Keys).
   - Deploy order for Android push, on staging and then production: migration `20261208300000_push_devices_android.sql` -> `send-push` with FCM -> the first Android build that registers (all three ship in the same PR's deploy; the migration keeps Android tokens out of the columns an older `send-push` reads, so any order is safe).
   - The Android build gets `google-services.json` (Firebase app `app.sovafit.client`) from the `production` Environment secret `ANDROID_GOOGLE_SERVICES_JSON_BASE64` (`.github/workflows/android-play.yml` writes it before prebuild and deletes it after; it is git-ignored). **Android OTA publishes need it too:** `app.config.ts` names it only when `apps/mobile/google-services.json` exists, and it is part of the Android fingerprint, so publish an Android update with the same file in place (decode the secret's value to that path, publish, delete it), or the update's runtime version won't match the Play build and no Android phone gets it. iOS publishes are unaffected. Push payload: `notification {title, body}`, `data {route, type}` (strings), `android.notification.channel_id` = the Settings group (`workouts`, `coach`, `community`; `default` for the test push), `tag`/`collapse_key` = the group's collapse id.

### Push notifications: check on the phone (TestFlight build, staging)

Do this once the step 8 secrets are set and a TestFlight build from this branch is on the phone (a locally built Debug app gets sandbox tokens, which the production sender rejects). Use a client account of a test coach.

1. Open the app, go to Today: the pink **Never miss a workout** card shows. Tap **Turn on notifications** -> **Allow**. The card goes away. In the SQL Editor `select user_id, app_version, updated_at from public.push_devices;` shows one row for the client.
2. Settings (gear) shows **Notifications · On · Quiet 10 PM – 7 AM**. Open it: no "off on this iPhone" banner; there is no "Comments on your meals" switch.
3. As the coach (web, staging), with the phone locked, each of these arrives within about a minute, with this text (message text is the only content that is shown):
   - assign a program -> "New workout assigned / Luca assigned you <program>." Tap opens Workouts.
   - edit a workout scheduled today -> "Today's workout changed / Luca updated <workout>." (about 2 minutes later). Tap opens that workout. Editing a workout on another day sends nothing.
   - set the client's reminder time (phone: Settings -> Notifications -> Reminder time) to the next half hour, with a workout today not started -> "Today: <workout> / Your workout is ready. Tap to start." (within 15 minutes of that time).
   - coach-log a session and finish it -> "Luca logged your session / Your sticker is waiting." Tap opens the sticker reveal the first time.
   - send a message "See you at 6" -> "Message from Luca / See you at 6" (the message text, up to 140 characters; a photo-only message says "Sent a photo"; three quickly -> "Luca sent 3 messages. Latest: ..."). With iOS Settings -> Notifications -> Sovafit -> Show Previews set to When Unlocked (phone locked) the body reads "Your coach sent you a message." instead. Tap opens the Coach chat. The app-icon badge shows the unread count and clears after reading the chat.
   - comment on a workout log -> "Comment on your workout / Luca commented on <workout>." Tap opens the summary.
   - change food targets -> "New food targets / Luca updated your daily targets." Tap opens Food.
   - post in the community -> "Community / Luca posted in <community>." Tap opens the post.
   - another member reacts to the client's post twice (two people) -> after about 5 minutes one "Sam and 1 other reacted to your post." A reaction taken back within 5 minutes sends nothing.
4. Switch **Messages** off, send a message: nothing arrives (`push_outbox.outcome = 'disabled'`). Switch it back on.
5. Quiet hours: set From to the current half hour; send a message: nothing until the To time, then it arrives.
6. **Still training?** off: tick a set, leave the app 20 minutes: no reminder. On again: the reminder returns.
7. Sign out: the `push_devices` row is gone; messages to that account no longer reach the phone. Sign in as another client: the row now belongs to them.
8. In iPhone Settings turn CalTracker's notifications off, reopen the app: Settings -> Notifications shows the yellow "Notifications are off for CalTracker on this iPhone." banner; **Open iPhone Settings** goes there.

## Deploy (staging)

- Merge a pull request to `main`: the CI workflow runs on the push, and when it finishes green the Deploy staging workflow starts by itself (`workflow_run` trigger, checking out the exact commit CI passed on). If CI is red, nothing is deployed and staging is not migrated. Fix forward with a new pull request.
- Or GitHub -> Actions -> Deploy staging -> Run workflow, branch `main`, action `deploy`. This skips the CI gate, so use it only for re-running a deploy of a commit you know is good. If you start it from any other branch the run fails immediately with `Run this workflow from main`.
- Production: "Promote to production" above.

After the gate, the staging deploy compares the checked-out commit with the tip of `main` (`git ls-remote`). On automatic runs, if a newer commit has been merged meanwhile, it skips with a notice ("a newer commit will deploy") so an older queued deploy never overwrites a newer one. (Production promotes the chosen commit, older ones included.)

The deploy job (`_deploy.yml`, both targets): build the web and admin apps (`cf:build`, `cf:build:staging` for staging) first, so a failed build stops before anything changes; run the built Workers locally with cookies; link the Supabase project, `supabase db push`, set Edge Function secrets (`PUBLIC_SITE_URL`, `RESEND_API_KEY`, `INVITE_FROM_EMAIL`, production also PostHog), `pnpm functions:deploy`, set the Worker secrets, deploy the already-built web and admin apps (`cf:deploy` / `cf:deploy:staging`), smoke test the live site in the same job (a second job in `production` would need a second approval), then mark the commit `deploy/<target>`. One staging deploy runs at a time (a newer pending one replaces an older pending one); Deploy production refuses to start while another production run is queued, waiting for approval or running, so an approval is never silently cancelled. The gate also checks, before anything changes, that every required secret is present (including the smoke coach on strict runs and `PROD_POSTHOG_KEY`).

### Short invite gap during a deploy

Between `supabase db push` and the end of `pnpm functions:deploy` (about 1 minute) the database is already new but the OLD send-invite function is still live. Invites sent in that window can fail with "Something went wrong" (the old function writes the old name column); the coach adds those clients again a minute later. (The other direction is covered: the new function still accepts the old dashboard's `fullName` invites for one release, so the few seconds before the new web app is live are fine.) For production deploys, either accept this one-minute gap or deploy during quiet hours.

### Keep open tabs working across deploys (skew protection)

Without it, a tab opened before a deploy can't save afterwards: the new version doesn't know the old page's server
actions, so the coach sees "The site was updated. Reload" (`stale_deploy`) and the page reloads to try again (unsaved
work is kept on the device and restored, see `apps/web/src/lib/page-draft.ts`). With skew protection, Cloudflare keeps
the last versions (up to 20, at most 7 days old) reachable and the Worker sends each old tab's requests to the version it
was loaded from, so its saves and page changes just work. (Script files the old tab hasn't loaded yet still come
from the current version; if one is missing, Next reloads that tab, and the draft brings unsaved work back.) It is OpenNext's experimental Cloudflare skew protection
(`apps/web/open-next.config.ts`, `next.config.ts` `deploymentId`, `apps/web/scripts/enable-skew-protection.mjs`).

It is **off until the product owner turns it on**. One time, in this order:

1. Cloudflare dashboard -> **Workers & Pages** (account overview, right-hand column): check the account has a
   **workers.dev subdomain** ("Your subdomain: <name>.workers.dev"). If it has none, set one (any free name). The
   Worker's own workers.dev address is switched off by the deploy; only per-version preview addresses are used.
2. Optional but tidier: create the `CF_WORKERS_SCRIPTS_API_TOKEN` secret (table above: Workers Scripts **Read** only).
   Without it the deploy uses `CLOUDFLARE_API_TOKEN`, which can already read scripts.
3. GitHub -> repo **Settings -> Secrets and variables -> Actions -> Variables** tab -> **New repository variable**:
   name `WEB_SKEW_PROTECTION`, value `true`.
4. Merge anything (or Actions -> Deploy staging -> Run workflow). In the "Deploy web app" step's log look for
   `Skew protection: preview URLs on`. Cloudflare -> Workers -> `caltracker-web-staging` -> Settings -> Domains &
   Routes should now show **Preview URLs: enabled**.
   If Preview URLs stay off, Cloudflare may want the Worker's workers.dev address on as well: remove the
   `"workers_dev": false` line from `apps/web/scripts/enable-skew-protection.mjs` (in a pull request) and deploy again.
5. Only tabs opened after that first protected deploy are covered (older ones have no deployment id yet).

To turn it off: delete the variable (or set it to anything but `true`); the next deploy is unprotected again.

Good to know before turning it on:
- Every uploaded version gets its own public address (`<version>-caltracker-web-staging.<subdomain>.workers.dev`), and
  Cloudflare can't delete versions. Sign-in, two-step and database row-level security still apply there, but a fix
  that lives only in the website's code does not reach those old addresses. Cloudflare Access can't be put in front of
  them without also blocking the Worker's own forwarding.
- An old tab runs old code against the newest database. Additive migrations are fine; a migration that renames or
  drops something an old version writes would still fail that old tab's save (it then shows the reload message).
- A request to an old version counts twice towards Worker requests and is a few milliseconds slower.
- If a deploy attempt fails after Cloudflare already took the version, the retry stops with `deploymentId ... has been
  used previously`: re-run the workflow (a new attempt gets a new id).

## Releasing a phone build

The phone reads one row, `public.app_config`, at launch and each time it comes back to the foreground. A phone whose
build number is below `ios_min_build` shows only the "Let's get you up to date" screen (signed in or out, no way to
dismiss it) with an **Update in TestFlight** button to `ios_update_url`
(it says **Update in the App Store** for any link that is not testflight.apple.com). `ios_latest_build` is shown on that screen as
"Newest (N)". If the phone can't read the row (offline, error), it never blocks.

1. Upload the build and wait until TestFlight shows it **approved** (Beta App Review) and available to the external
   **Client** group.
2. Only then, in the Supabase Dashboard -> SQL Editor of that project (staging or production), run one statement with
   that build number (here build 4):

   ```sql
   update public.app_config set ios_latest_build = 4, ios_min_build = 4;
   ```

   `updated_at` updates by itself. Check with `select * from public.app_config;`.

**Never set `ios_min_build` before the build is approved for the Client group.** Every tester on an older build is
blocked at once, and TestFlight has nothing newer for them to install. To undo a mistake, set it back:
`update public.app_config set ios_min_build = 0;` (0 = nobody is blocked).

Only the SQL Editor (postgres) and the service role can change the row; the app can only read it.

## Switching community recipes on

Product owner's decision only: from then on members see the recipes that others share.
`update public.app_config set community_recipes_min_build = <build number>;` Sharing works once `ios_min_build` is at
least that number. Setting it back to `null` stops new shares but does **not** hide recipes already shared.

## Create the smoke coach (after the first deploy)

Each environment's smoke test needs its own coach who has a password. Production already has one (workspace "Smoke
Test"; copy its three secrets to the `PROD_SMOKE_COACH_*` names). For staging:

1. Actions -> Deploy staging -> Run workflow (branch `main`), `action = provision-coach`, with a mailbox you control (for example `smoke@sovafit.app` forwarding to you), a first name (last name optional) and a workspace name such as `Smoke Test`.
2. Open the invite email, follow the link (it lands on `/set-password` on https://test.sovafit.app) and choose a password.
3. Add the `staging` Environment secrets `STAGING_SMOKE_COACH_EMAIL` (that email) and `STAGING_SMOKE_COACH_PASSWORD` (that password).
4. Re-run Deploy staging (or merge the next change). Until the secrets exist, the automatic smoke job fails by design.
5. Give it two-step sign-in (next section). Until then the signed-in smoke checks skip with a warning.

## Give the smoke coach two-step sign-in (one time)

Since two-step sign-in, a password alone only reaches the code step, so the smoke test also needs the smoke coach's
authenticator secret. Do this once, by hand, in a private browser window (nothing is saved on your computer):

1. Open the environment's sign-in page (`https://test.sovafit.app/sign-in` for staging, `https://coach.sovafit.app/sign-in`
   for production), sign in with the smoke coach's email and password (Continue).
2. "Check it's you": press **Email me a code**, open the email in the smoke mailbox, type the code, Continue.
3. "Secure your account": pick **Authenticator app** (not Face ID / Touch ID: the test can't use a passkey).
4. Under the QR code is the secret (groups of 4 letters and digits). Copy it exactly. Add it to your authenticator app
   too (scan the QR code), so a person can still sign in as the smoke coach.
5. Type the 6-digit code from the app, **Verify**.
6. "Recovery codes": Download them and keep them with the smoke coach's password (password manager), then **I saved them**.
7. GitHub -> Settings -> Environments -> staging (or production) -> Add environment secret: name
   `STAGING_SMOKE_COACH_TOTP_SECRET` (or `PROD_SMOKE_COACH_TOTP_SECRET`), value = the secret from step 4 (spaces are
   fine, they are ignored).
8. Actions -> Deploy staging -> Run workflow (branch `main`, action `deploy`). The smoke job must show the signed-in
   checks as passed, not skipped. Close the private window.

Each run then signs in as the smoke coach: the password goes straight to Supabase Auth (as the iPhone app does),
because Cloudflare Turnstile on the website's form never lets an automated browser through, which is what it is for.
Everything after that is the website's real two-step flow: the coach pages must send that password-only session to
`/security/verify`, the test types a code worked out from the secret (without "Trust this device"), and only then
do the coach pages open.
It never reuses a code (Supabase refuses a used one, and 5 wrong codes lock code entry for 15 minutes), so it may wait
up to half a minute for a fresh one. If the smoke job fails with the code step locked, wait 15 minutes and re-run.

Never put the secret in chat, files or logs: with the password it is a full sign-in. If it may have leaked: Admin site
-> the smoke coach -> **Reset two-step sign-in**, change the password (Forgot password?), repeat the steps above and
update both GitHub secrets.

## A coach cannot get in (expired or used-up invite link)

Invite and reset links are valid for 1 hour (`otp_expiry`) and work once. Ways back in, in order of preference:

1. **Self-service**: the coach opens `https://coach.sovafit.app/sign-in`, clicks "Forgot password?", enters their email and follows the emailed link (Continue, then choose a password). The page always says "If that email has an account, we've sent a link", whether or not the account exists. Supabase limits how often an address can be emailed.
2. **From us**: on production, the admin site (https://admin.sovafit.app) creates and re-invites coaches; on staging, Actions -> Deploy staging -> `provision-coach` again with the same email. If that coach owns a workspace but has never signed in, a new set-password email is sent (the run says so). Nothing else changes. If they have signed in before, nothing is sent: use option 1.
3. **Fallback in the dashboard**: Supabase Dashboard -> Authentication -> Users -> the user -> **Send password recovery**.

## Edge Function checks

`pnpm functions:check` syncs the shared code and type-checks every Edge Function's `index.ts` with Deno (`pnpm functions:test` runs the tests). Run it before `pnpm functions:deploy`.

Both deploy and check **every** directory in `supabase/functions` except `_`-prefixed shared code (`_shared`) and test-only directories (`scripts/edge-functions.ts`, via `scripts/functions.sh`), so a new function needs no list edit. A function directory without an `index.ts` or without a `[functions.<name>]` section in `supabase/config.toml` (verify_jwt, import_map) fails the deploy instead of being skipped; `pnpm check` runs the same check.

Invite sending limits: the dashboard sends 20 invites per call, one call after another (a CSV can hold 200 rows). The function stops after 120 s and reports the rows it did not reach as "Not sent yet — use Resend" without changing them. A Resend click within 2 minutes of the last send changes nothing and sends no email (the earlier link still works); after 2 minutes it sends a new link and the old one stops working.

## Seed (staging only)

Seeds only ever touch the staging project: the seed job refuses the production ref. Made-up data only, never rows
copied from production. Actions -> Deploy staging -> Run workflow (branch `main`):

- `action = import-exercises`: loads the exercise library (876 free-exercise-db exercises plus 10 Sovafit extras) and its pictures. Each source picture is downloaded from the pinned free-exercise-db commit, checked against the sha256 in `scripts/exercise-images-manifest.json`, and stored as a WebP (at most 1600 px) plus a 320 px `-thumb.webp`. Safe to repeat: pictures already in the bucket are skipped. Which exercise gets which picture, and which have none, is in `scripts/exercise-image-match-report.md`.
- `action = provision-coach`: fill `coach_email`, `coach_first_name`, `coach_last_name` (optional) and `workspace_name`. Creates the coach, the workspace and sends the invite email (the link opens `/set-password`). Safe to repeat: an existing owner is left unchanged, except that one who has never signed in gets a new set-password email.

These use `STAGING_SUPABASE_SECRET_KEY`. The values are passed as environment variables and the key is never printed.

## Test fixtures (staging only)

Device and web checks on staging use these instead of making their own data. `.github/workflows/staging-fixtures.yml`
tops them up after every successful Deploy staging, daily at 10:00 UTC, and on Run workflow; it runs
`scripts/staging-fixtures.sh`, which runs `scripts/staging-fixtures.sql` through the Management API and then fails the run
if anything is still missing. The script refuses every project but staging (`ebyatnchismchxdlgjnl`), production by name.

For the test client `test-client@sovafit.app` (Dana K.) and the smoke coach `smoke@sovafit.app`, it guarantees:

- a custom metric the coach created (`Fixture · Push-ups`, Dana only);
- a metric value logged by the coach, and one logged by Dana (added on `Fixture · Push-ups` when missing);
- an unstarted `Fixture · Squat + treadmill` workout on Dana's today and on her tomorrow (her time zone, as the app
  counts days), each with Walking (treadmill), a `cardio_incline` exercise;
- a meal plan on every day from Dana's today to the Sunday of next week (so the Shopping list has this week and next):
  the coach plan `Fixture · Shopping week`, Mon-Sat: Breakfast Milk + Orange juice (two items), Lunch
  `Fixture · Olive oil rice bowl` or `Fixture · Salmon tray bake` (an "or" slot), Dinner the tray bake, Snack "Pick from
  recipe book"; Sunday free. Both recipes have prep and cook minutes and olive oil, so the Shopping list shows recipe
  lines and ml amounts. No recipe photos (SQL cannot upload to Storage). It is
  assigned for 4 weeks from the first day none of Dana's plans covers. If another plan of hers runs on or after that
  day, nothing is assigned (that would end her plan) and the run fails, saying so: end that plan, then run it again.
  Her other plans named `Fixture · ...` (left by a device check) neither block nor count as covering a day: while one
  still runs, the plan is assigned from her today, which ends the leftover;
- a swapped meal: while Dana has no swap on a running plan day from today to the Sunday of next week, she swaps Dinner for the rice bowl on
  the first Mon-Sat of the fixture plan whose Dinner nobody has changed (the coach gets a bell line, no push);
- a recipe of Dana's own, `Fixture · Egg and rice bowl`, with 3 ingredients from the food database (nutrition worked out by `save_recipe`, written as Dana).

Only what is missing is added; apart from ending a leftover `Fixture · ...` meal plan, nothing else is changed or deleted. Added rows are named `Fixture · ...` (workouts also
carry a note), and metric values are logged on the fixture metric. Rows are written as the coach or Dana would write
them (their role and JWT claims, so RLS and triggers apply; Dana's phone may get a "new workout" or meal plan push). Coach rows
borrow the smoke coach's live two-step session, which the deploy smoke test renews; if there is none, the run fails and
says so: sign in as the smoke coach on test.sovafit.app (or run Deploy staging) and run it again.

Locally (staging token from the Keychain):

```sh
STAGING_SUPABASE_ACCESS_TOKEN=$(security find-generic-password -s sovafit-staging-access-token -w) bash scripts/staging-fixtures.sh
```

### Screenshot-only accounts

`scripts/staging-shots.sh` adds a separate "Shots Coaching" workspace on staging (`is_test`) with `shot-coach@`, `shot-marco@` and
`shot-priya@sovafit.app`, so chats that capture phone screens can sign in without the owner: a program with a superset and an
unstarted workout today (Marco), a finished Full Body A each, and a short chat per client. It never touches `demo-*`, the test
client or production (it refuses every project but staging), and re-running adds only what is missing and sets the three accounts back to
the password file. The repo is public, so no password is committed: the first run makes a random one in
`~/sovafit/scripts/staging-shots.local.json` (git-ignored, mode 600, never printed). Chats that need to sign in read `.password`
from that file. Run:

```sh
STAGING_SUPABASE_ACCESS_TOKEN=$(security find-generic-password -s sovafit-staging-access-token -w) bash scripts/staging-shots.sh
```

## Roll back

- Production, fastest: Cloudflare dashboard -> Workers -> `caltracker-web-staging` / `caltracker-admin` -> Deployments -> roll back in one click (or `wrangler rollback --name caltracker-web-staging`). Use this first, especially for commits from before the split.
- Production, by commit: re-run Deploy production with the previous good `sha` (tick `skip_migrations` if its migrations are behind production's). A commit from before the split has no `deploy/staging` status, so it also needs `allow_unstaged`; the Worker-config check is skipped for it and its own `wrangler.jsonc` is used.
- Staging: revert the bad commit in a pull request and merge it (once CI is green it redeploys the previous behaviour), or roll back `sovafit-web-staging` in the Cloudflare dashboard.
- Automatic: a deploy that fails or is cancelled after a Worker changed rolls the changed Workers back to the versions recorded before that deploy, except after destructive migrations with `allow_destructive` (see "Deploy safety checks"). Edge Functions and secrets stay on the new commit; the summary has the commands to redeploy the last good commit's functions. The run summary and the `rollback-targets-<target>` artifact have the version ids for a rollback by hand.
- Database: forward-fix only (never rolled back automatically). Never edit or delete an applied migration; add a new migration that undoes or corrects the change.

## If the Cloudflare proxy session refresh fails

`apps/web/src/proxy.ts` (Next 16 Node.js middleware) refreshes the Supabase session cookies. OpenNext on Cloudflare marks Node.js middleware support as experimental. The smoke test expires the stored session (sets `expires_at` in the past while keeping the refresh token), reloads the page, and checks the user stays signed in and the cookies were rewritten.

If that check fails on staging, fallback (a deliberate deviation, record it in the plan):

1. Remove `src/proxy.ts`.
2. Refresh the session in the browser with the browser Supabase client (`createBrowserClient`, which auto-refreshes and writes the cookies) from a small client component in the root layout.
3. Keep `requireCoach()` as the server-side gate for every coach page, so unauthenticated users are still redirected to `/sign-in`.
4. Redeploy and re-run the smoke test.

## Moving hosts

App code uses no Cloudflare APIs. Moving to Vercel means deleting `wrangler.jsonc`/`open-next.config.ts`, deploying with Vercel's Next.js support and changing DNS.

## Coach website recordings and server errors

- Coach-website recordings are **off** (security batch, 2026-11-21): coach pages show client data and there is no consent banner yet. The staging build no longer sets `NEXT_PUBLIC_SESSION_REPLAY`, and the coach layout no longer mounts `SessionReplayGate` (a unit test checks it is mounted nowhere). Turning recordings back on needs a consent banner and a privacy policy change first.
- PostHog people are identified by internal user id only. Name, email and workspace name are no longer sent, are unset on the next sign-in, and `beforeSend` drops them if anything tries to set them.
- Recordings hide all typed text, page text not marked `data-ph-safe`, photos, charts and attributes; network and console recording are off. See `apps/web/src/lib/analytics/replay-config.ts`.
- Server errors (server actions, page renders, route handlers and Edge Functions; see docs/runbooks/monitoring.md) are sent as `$exception` with only a code, the place (`where`), an error class name and the user id. The key is `POSTHOG_SERVER_KEY`, set by Deploy production from `PROD_POSTHOG_KEY` on the production web Worker and in the production Edge Function secrets (staging sends nothing). Without it nothing is sent.
