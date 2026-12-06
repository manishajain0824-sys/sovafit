# Coach billing step 2: self sign-up and 30-day trial — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `app_config.billing_enabled` is true, a coach signs up on sovafit.app/signup (email code, Turnstile, limits), gets a workspace on a 30-day, 15-client trial, signs in to the coach site and does today's two-step set-up; the coach site shows the trial's days left and, after it, the Free plan (5 clients). While the switch is false nothing changes.

**Architecture:** Public Supabase sign-up stays off (`[auth] enable_signup = false`). The website's server actions do everything with the service role: `signup_start` (checks, limits, pending row with a hashed 6-digit code) → email the code (Resend; Mailpit locally) → `signup_check_code` → `auth.admin.createUser` (email confirmed, password) → `signup_complete` (trial claim, workspace, owner, billing row). Session cookies are per host, so the coach is sent to `coach.sovafit.app/sign-in?email=…&welcome=1` and signs in there (normal sign-in, then the two-step set-up). Trial expiry is a pg_cron SQL job; the two trial emails are sent by a new Edge Function `billing-trial`, called hourly by pg_cron like `send-push`. Everything checks `billing_enabled`.

**Tech Stack:** Postgres/pgTAP (Supabase), Next.js server actions + vitest, Deno Edge Function + deno test, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-29-coach-billing-design.md` (§2 trial, §4 steps 2-3 and 5, §7 market, §8.1, §8.3 sign-up, §8.4 emails, §15 abuse, §17).

> **Amendment (owner decisions, 30 Nov):** a business name already in use no longer blocks a new person. There is no
> `business_used` status or notice; `signup_complete` gives the trial and records a `billing_events` row
> (`trial_flag_business_name`) for the admins, and `trial_claims.business_key` is no longer unique. One trial per
> person (normalised email) stays. One trial reminder, 3 days before the end. Migrations are renumbered
> 20261130300000 / 20261130300100 (after #70).

## Global Constraints

- Every new behaviour is behind `app_config.billing_enabled` (stays false). With it false: the sign-up page renders today's "Request access" form unchanged; the new RPCs refuse (`signup_closed`, SQLSTATE 55000); no trial email is claimed or sent; the coach site shows no banner and `/subscription` is 404.
- Trial: 30 days (`TRIAL_DAYS`), cap 15 (`TRIAL_CLIENT_LIMIT`), no card; after it, Free = 5 clients. Words in code: subscription / tier / billing, never "plan".
- Market: from `CF-IPCountry` only (IN → `inr`, else `usd`), decided in SQL; the `?region=` override never changes it.
- One trial per person and per business: normalised email (lowercase, `+tag` stripped, Gmail/Googlemail dots removed) and business key (lowercase letters and digits only) in `trial_claims`, kept after a workspace is deleted. Existing accounts and existing workspace names also count.
- No account enumeration: the form answers the same "we sent you a code" for a new, existing or trial-used email; the email itself says which.
- Disposable email domains blocked; Turnstile on both steps; rate limits per email, per visitor (salted hash, as the site forms) and a daily total.
- Migrations: `20261130300000_coach_signup.sql`, `20261130300100_billing_trial_jobs.sql`. Local DB is shared: every supabase command runs under `flock /tmp/sovafit-localdb.lock`; never `supabase stop`.
- Admin-created coaches unchanged (`admin_create_coach` untouched; its trial_ends_at stays null).
- No host-specific APIs (CF-IPCountry read as a plain header). TypeScript strict.

## Review Focus

1. **`?region=in` on sign-up** — a US visitor must not get an INR workspace by adding the override: market comes from `cf-ipcountry` in the action and is mapped in SQL. Test: action unit test with `region=in` + `cf-ipcountry: US` → RPC gets `p_country: 'US'`; pgTAP: country `US` → `usd`, `IN` → `inr`, null → `usd`.
2. **Same person, different spelling** (`A.B+x@GoogleMail.com` vs `ab@gmail.com`; business "Fit-Co" vs "fit co") — must count as the same trial. pgTAP on `private.normalise_email`, `private.business_key` and on `signup_start` returning `trial_used` / `business_used` / `exists`.
3. **Brute-forcing or replaying the code** — 5 wrong tries lock the pending row; an expired, superseded or completed row never verifies; a second `signup_complete` fails. pgTAP.
4. **Account created but workspace step fails** — the auth user is deleted again so the email can retry. Action unit test.
5. **Switch flipped off mid-flow** — `signup_check_code` / `signup_complete` refuse when billing is off; trial-email claim returns nothing. pgTAP.

---

### Task 1: Shared billing helpers and email templates

**Files:**
- Create: `packages/shared/src/billing/disposable-domains.ts`, `packages/shared/src/billing/trial.ts`, `packages/shared/src/email/billing-emails.ts` (+ `.test.ts` each)
- Modify: `packages/shared/src/index.ts`

**Interfaces (produces):**
- `isDisposableEmail(email: string): boolean` — domain (and parent domains) in a built-in list.
- `trialState(input: { billingEnabled: boolean; status: BillingStatus | null; trialEndsAt: string | null }, now: Date): TrialState` where `TrialState = { kind: 'none' } | { kind: 'trial'; daysLeft: number; endsAt: string } | { kind: 'ended' }`. `daysLeft = ceil((end-now)/1 day)`, min 1 while end > now. `ended` when (status `free`, or `trialing` with end ≤ now) and trialEndsAt not null. `none` when billing off, trialEndsAt null, or any other status.
- `renderSignupCodeEmail({ firstName, code })`, `renderSignupNoticeEmail({ firstName, reason: 'exists' | 'trial_used' | 'business_used', signInUrl })`, `renderWelcomeEmail({ firstName, workspaceName, trialEndsAt, timeZone, signInUrl })`, `renderTrialEndingEmail({ firstName, trialEndsAt, timeZone, subscriptionUrl })`, `renderTrialEndedEmail({ firstName, subscriptionUrl })` → `{ subject, html, text }` (via `emailLayout`, HTML escaped).

- [ ] Write tests: disposable (`a@mailinator.com` true, `a@sub.mailinator.com` true, `a@gmail.com` false, case-insensitive); `trialState` (billing off → none; 30-day trial at start → daysLeft 30; 1 hour left → 1; ended; comped → none; null end → none); emails (subject strings, code in text/html, `<script>` in name escaped, date in the time zone, "5 clients" in ended).
- [ ] Run `npx -y pnpm@10.34.9 --filter @caltracker/shared test` → FAIL.
- [ ] Implement; export from index.
- [ ] Run → PASS. Commit `feat(shared): sign-up and trial helpers and emails`.

### Task 2: Sign-up database (migration 20261130300000_coach_signup.sql)

**Files:** Create migration and `supabase/tests/coach_signup.test.sql`; regenerate `packages/shared/src/database.types.ts`.

**Interfaces (produces), all `security definer`, `search_path = ''`, execute for `service_role` only:**
- `private.normalise_email(text) returns text` (immutable), `private.business_key(text) returns text` (immutable).
- Tables `public.trial_claims (normalised_email pk, business_key unique, workspace_id → workspaces on delete set null, claimed_at)`, `public.coach_signups (id uuid pk, email, normalised_email, first_name, last_name, business_name, market, country, timezone, code_hash, attempts, expires_at, verified_at, completed_at, user_id → auth.users set null, workspace_id → workspaces set null, created_at)`. RLS on, no grants to anon/authenticated (and none needed by service_role: functions only).
- `public.signup_start(p_id uuid, p_email text, p_first_name text, p_last_name text, p_business text, p_country text, p_timezone text, p_code_hash text, p_visitor text) returns text` → `'code' | 'exists' | 'trial_used' | 'business_used'`. Raises `signup_closed` (55000) when billing off; `22023` on bad input (business 1-80 chars, names ≤ 100); `PT429 signup_limit` (email 5/day, visitor 5/hour and 20/day) or `PT429 signup_busy` (all sign-ups 60/day). Only `'code'` inserts a row (expires in 15 minutes) and expires the email's older pending rows.
- `public.signup_check_code(p_id uuid, p_code_hash text) returns jsonb` → `{ ok: true, email, first_name, last_name, business_name }` (sets verified_at) or `{ ok: false, reason: 'wrong' | 'expired' }`; 5 wrong → expired. Raises `signup_closed` when off.
- `public.signup_complete(p_id uuid, p_user_id uuid) returns uuid` (workspace id). Requires verified within 30 minutes, not completed, user exists with that email and no membership/admin row. Inserts trial_claims (unique → `23505 trial_used`), workspace, owner member, sets workspace_billing `market`, `status 'trialing'`, `tier_code 'free'`, `trial_ends_at = now() + 30 days`, `signup_ip_country`, `normalised_email`, `timezone`; marks completed.

- [ ] Write pgTAP test (plan count fixed): normalise/business key cases; billing off → every RPC raises 55000; on: new email → 'code' + row; existing auth email (different spelling) → 'exists'; claimed email → 'trial_used'; existing workspace name "Smoke Test" spelled differently → 'business_used'; wrong code ×5 → expired; right code → ok; complete → workspace, owner member, billing row (trialing, 15 via `private.client_limit`, ends ≈ 30 days, market inr for IN, usd for US/null); second complete raises; anon/authenticated can't execute or select; rate limit raises PT429 on the 6th start for one email.
- [ ] Run under the lock: `db reset` then `supabase test db` → new test FAILS.
- [ ] Write migration. Run → PASS (whole pgTAP suite). Regenerate types. Commit `feat(db): coach self sign-up with a 30-day trial`.

### Task 3: Trial expiry and trial-email jobs (migration 20261130300100_billing_trial_jobs.sql)

**Interfaces (produces):**
- `private.billing_expire_trials() returns integer`: billing on → `trialing` with `trial_ends_at <= now()` → `free`; returns rows changed; off → 0. pg_cron `billing-expire-trials` hourly.
- Table `public.billing_email_log (workspace_id → workspaces cascade, kind text check in ('trial_ending','trial_ended'), about timestamptz, sent_at, pk(workspace_id, kind, about))`, RLS on, no grants.
- `public.claim_trial_emails() returns table (workspace_id uuid, kind text, about timestamptz, email text, first_name text, timezone text)` (service_role): billing off → no rows. `trial_ending`: trialing, `trial_ends_at` in (now, now + 3 days]. `trial_ended`: free, `trial_ends_at` in [now - 7 days, now]. Inserts the log row (on conflict skip) so each is returned once.
- `public.unclaim_trial_email(p_workspace uuid, p_kind text, p_about timestamptz) returns void` (service_role).
- `public.billing_trial_dispatch() returns void`: billing off → return; else Vault `billing_trial_url` / `billing_trial_secret` (55000 if missing) → `net.http_post` with header `x-billing-secret`. pg_cron `billing-trial-emails` hourly at :25.

- [ ] pgTAP `supabase/tests/billing_trial_jobs.test.sql`: off → expire 0, claim empty, dispatch no error; on → expire moves only due self-sign-up trials (null trial_ends_at untouched, comped untouched); claim returns ending/ended once; unclaim makes it claimable again; grants.
- [ ] Run → FAIL; migrate; run → PASS; regenerate types. Commit `feat(db): trial expiry and trial email jobs`.

### Task 4: Edge Function billing-trial

**Files:** `supabase/functions/billing-trial/index.ts`, `index.test.ts`; modify `supabase/config.toml` (`verify_jwt = false`), root `package.json` (functions:check/deploy lists), `.github/workflows/deploy-staging.yml` (`BILLING_TRIAL_SECRET`).

**Interfaces:** `createHandler({ supabaseAdmin, cronSecret, mailer, coachSiteUrl })` — POST with `x-billing-secret`; 401 without it; calls `claim_trial_emails`, sends `renderTrialEndingEmail` / `renderTrialEndedEmail` with `${coachSiteUrl}/subscription`, unclaims on failure; `200 { sent, failed }`.

- [ ] Deno tests (fake client + mailer): 401 bad secret; sends both kinds; failure unclaims; 405 on GET.
- [ ] Run `pnpm functions:test` → FAIL; implement; → PASS; `pnpm functions:check`. Commit `feat(functions): trial reminder emails`.

### Task 5: Sign-up server logic (web)

**Files:** `apps/web/src/lib/marketing/signup.ts` (+ test), `apps/web/src/lib/marketing/signup-db.ts` (service client RPC wrappers), `apps/web/src/app/marketing/signup/actions.ts` (+ test); modify `apps/web/src/lib/marketing/mailer.ts` (`sendEmail({ to, subject, html, text })`, Mailpit via `MAIL_CATCHER_URL` when no key in development), `apps/web/src/lib/coach-security/turnstile-field.ts` (actions `sign_up`, `sign_up_code`).

**Interfaces:**
- `parseSignup(form): { ok: true; data: { firstName; lastName; business; email; password; timezone } } | { ok: false; field; message }` (name split on first space; password ≥ `PASSWORD_MIN_LENGTH` and ≤ 72; honeypot; disposable → email error).
- `newSignupCode(): string` (6 digits, crypto), `signupCodeHash(id, code): Promise<string>` (SHA-256 hex of `sovafit-signup:${id}:${code}`), `coachOrigin(host: string | null): string` (`sovafit.app` → `https://coach.sovafit.app`; `127.0.0.1:p`/`localhost:p` → `http://localhost:p`), `billingEnabled(): Promise<boolean>`.
- Actions `startSignup(prev: SignupState, form)` and `finishSignup(prev, form)`; `SignupState = { step: 'details' | 'code'; signupId: string; email: string; message: string; field: SignupField | null; attempt: number }`. finishSignup redirects to `${coachOrigin}/sign-in?email=…&welcome=1`.

- [ ] Unit tests (mocked deps, as `app/marketing/actions.test.ts`): parse cases; billing off → refused, no RPC; region override doesn't change country; Turnstile fail; status 'exists' sends the notice email yet answers like 'code'; wrong code message; createUser ok + complete fails → deleteUser called; success → welcome mailed and redirect URL.
- [ ] FAIL → implement → PASS. Commit `feat(web): sign-up server actions`.

### Task 6: Sign-up page and sign-in welcome

**Files:** `apps/web/src/components/site/signup-form.tsx`; modify `apps/web/src/app/marketing/signup/page.tsx` (billing on → `SignupForm` with the mockup's copy "Start your 30‑day free trial"; off → today's JSX unchanged), `site.module.css` (code step), `apps/web/src/app/(auth)/sign-in/page.tsx` + `sign-in-form.tsx` (`email` prefill, `welcome=1` notice "Your account is ready. Sign in to set up two-step sign-in.").

- [ ] Covered by e2e (Task 8) plus a vitest render test that the page picks the form by the switch.
- [ ] Commit `feat(web): self sign-up page`.

### Task 7: Trial state in the coach site

**Files:** `apps/web/src/lib/billing.ts` (`loadTrialState(supabase, workspaceId): Promise<TrialState>`), `apps/web/src/components/trial-banner.tsx`, modify `(coach)/layout.tsx`; create `(coach)/subscription/page.tsx` (404 when billing off; shows trial/free state, client limit, "Paid plans open soon", support link).

- [ ] vitest for the banner text (days left, singular "1 day", ended copy with link to `/subscription`).
- [ ] Commit `feat(web): trial days left in the coach site`.

### Task 8: End-to-end

**Files:** `apps/web/e2e/coach-signup.spec.ts`, `playwright.config.ts` env (`MAIL_CATCHER_URL`).

- [ ] Serial spec: billing off → /signup shows "Request access" form and no password field; billing on (set through the service client, restored in `finally`) → fill details → code from Mailpit → password kept → lands on coach sign-in with email filled and the welcome note → sign in → two-step set-up page; then the trial banner on the coach site; a second sign-up with the same email gets the notice email, not a code.
- [ ] Run the spec + `public-site.spec.ts`. Commit `test(e2e): coach self sign-up`.

### Task 9: Docs, env, checks, PR

- [ ] `.env.example` / runbook note (Vault secrets `billing_trial_url`, `billing_trial_secret`, `BILLING_TRIAL_SECRET`, `MAIL_CATCHER_URL`).
- [ ] `pnpm check`, pgTAP, `functions:test`, e2e specs; push; PR.
