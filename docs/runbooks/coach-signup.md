# Coach self sign-up and the 30-day trial (billing step 2)

Everything here is off until an owner switches billing on (`app_config.billing_enabled`, false today). While it is
off, sovafit.app/signup is the "Request access" form, nothing below runs and the coach site looks as it always has.

## What a coach sees once it is on

1. sovafit.app/signup: name, business name, email, password, Cloudflare check → "Check your email".
2. A 6-digit code by email (15 minutes, 5 tries) → "Create my account".
3. The coach site's sign-in (coach.sovafit.app/sign-in) with "Your account is ready" (the email is typed again; it is never put in the address). Session
   cookies belong to one site, so the coach signs in once here, then does the two-step set-up like every coach.
4. A trial of 30 days, every feature, up to 15 clients, market (USD or INR) from where they signed up
   (Cloudflare's `CF-IPCountry`, never the site's `?region=` link). A line at the top of every coach page counts the
   days; Settings → Subscription (`/subscription`) says paid plans open soon (paying is Step 3).
5. 3 days before the end: "Your trial ends soon". At the end: the workspace moves to Free (5 clients) and gets
   "Your trial has ended". Nothing is deleted.

Emails: the code, the welcome and the "no code for you" notice come from the website (`RESEND_API_KEY`,
`SIGNUP_FROM_EMAIL`, default hello@sovafit.app); the two trial emails come from the `billing-trial` Edge Function.

## Abuse protections

- One trial per person: the email is normalised (lower case, `+tag` removed, Gmail dots removed, googlemail = gmail)
  and kept in `trial_claims` for 3 years, also when the workspace or account is deleted. An email that already has an account
  counts too.
- **Privacy policy:** it must say that we keep this normalised email after an account is deleted, only to stop the
  same person from taking a second free trial (trial-abuse prevention). Add this before billing is switched on.
- Same business name, different person (owner decision, 30 Nov): allowed, with its own trial. The business name is
  reduced to letters and digits; when it matches another workspace or trial, a `billing_events` row with
  `event_type = 'trial_flag_business_name'` is recorded for the admins (`select * from billing_events where event_type =
  'trial_flag_business_name'`; the admin billing pages can list it).
- The form always answers "we sent you a code". A known email gets an email saying it already has an account (or had a
  trial) instead, and the database stores a decoy sign-up under the same id, so the code step answers the same too
  ("wrong", then locked after 5 tries). Nobody can find out from the form who is a customer. The code and notice
  emails never repeat the name that was typed (the inbox isn't proved yet).
- Codes are stored as HMAC-SHA-256 keyed with `SIGNUP_CODE_PEPPER` (required in production, 32+ characters).
- Throwaway email services are refused (`packages/shared/src/billing/disposable-domains.ts`; add domains there).
- Limits (SQLSTATE PT429): 5 sign-ups per email a day, 5 an hour and 20 a day per visitor (salted address hash,
  `SITE_FORM_IP_SALT`; an IPv6 visitor counts by its /64), and daily totals of 60 code emails and 40 notice emails
  (Resend's free plan sends 100 a day, invites included). When either total is used up, every sign-up gets the same
  "busy" answer (so it reveals nothing); the website logs it and reports `signup_busy` to PostHog. A failed send gives
  the same error whichever email it was.
- In production the website refuses sign-ups without `SITE_FORM_IP_SALT` or `SIGNUP_CODE_PEPPER` (fails closed).
- Supabase Auth's own public sign-up stays off; accounts are created by the website's server only after the code.
  If the last step's answer is lost, the website checks whether it committed before undoing the account; if even that
  check fails, the account is kept, `signup_complete_unknown` is reported, and the coach is asked to email support
  (an admin checks `coach_signups` for that email and finishes or removes it).
  If the undo itself fails, the account also stays: `signup_undo_failed` is reported, the server log has the account id,
  and the coach gets the same message. Before removing such an account by hand, change its email to
  `undone-<id>@join.invalid`: deleting it under its own email erases every client invite sent to that person.

## Data kept

| What | Kept | Why |
|---|---|---|
| `coach_signups` (email, name, business, country, time zone, code hash) | unfinished (abandoned, expired, decoys): deleted 7 days after they started; finished: until the account is deleted (cascade), at most 3 years after completion. Daily `privacy-retention` job, also while billing is off | the sign-up in progress; which account it made |
| `trial_claims` (normalised email, business key) | 3 years after the claim (daily `privacy-retention` job), also after the account or workspace is deleted | one trial per person (privacy policy says so, above) |
| `billing_email_log` | with the workspace | each trial email goes once |

Admin-created coaches (admin site "Add coach") get no `trial_claims` row: their trial is set by the admins (it starts
at launch), and the same email can't self-sign-up anyway because it already has an account. This is intended; an
admin who deletes such a coach and wants to block a later self sign-up must add the claim by hand.

Trial emails are sent **at most once** per trial end date: the database claims each before sending, and a failed send
is handed back for the next hourly run. If the function dies between a successful send and its reply, the email is not
sent twice; if it dies after claiming but before sending, that one email is skipped (acceptable for reminders).

## Switching it on (staging first)

1. Worker secrets (coach website): `RESEND_API_KEY`, `SITE_FORM_IP_SALT`, `SUPABASE_SECRET_KEY` (already set for the
   site forms), and `SIGNUP_CODE_PEPPER` (32+ characters: `openssl rand -base64 48`; required, sign-up refuses without it). Turnstile: the sovafit.app hostname must be on the widget (already needed for the site forms).
2. Trial emails: pick a random secret (`openssl rand -base64 32`) and
   - GitHub secret `STAGING_BILLING_TRIAL_SECRET` (or `PROD_BILLING_TRIAL_SECRET`; the deploy workflow sets it on the Edge Functions), and
   - Vault, in the SQL editor:
     `select vault.create_secret('<secret>', 'billing_trial_secret');`
     `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/billing-trial', 'billing_trial_url');`
3. `update public.app_config set billing_enabled = true;`
4. Try it: sign up with a real inbox, check the welcome email, sign in, set up two-step sign-in, see "Free trial: 30
   days left".

Off again: `update public.app_config set billing_enabled = false;` Sign-up returns to "Request access" at once,
trial emails stop, the banner disappears. Accounts already made stay.

## Jobs

| pg_cron job | When | What |
|---|---|---|
| `billing-expire-trials` | hourly at :05 | trials past their end → Free; unfinished sign-ups older than 7 days deleted |
| `billing-trial-emails` | hourly at :25 | posts to `billing-trial`, which sends what `claim_trial_emails()` returns |
| `privacy-retention` | daily at 03:15 UTC, billing on or off | trial claims older than 3 years, unfinished sign-ups older than 7 days and finished sign-ups older than 3 years deleted (`private.privacy_retention()` returns the counts) |

With billing on but the Vault secrets missing, `billing-trial-emails` fails loudly in `cron.job_run_details`.

Code: `supabase/migrations/20261130300000_coach_signup.sql`, `20261130300100_billing_trial_jobs.sql`,
`20261130500100_trial_record_retention.sql`,
`apps/web/src/app/marketing/signup/`, `supabase/functions/billing-trial/`.
