# Coach sign-in security

Two-step sign-in for the coach website (apps/web) and its admin reset (apps/admin). Mockups SEC1–SEC4, approved by
the product owner on 2026-11-21. Clients (the iPhone app, invite acceptance) are not affected: they keep signing in with
email and password only, and nothing here runs for them.

## The rule

A coach session counts as **secure** only if one of these is true (`apps/web/src/lib/coach-security/rule.ts`):

1. **Passkey sign-in.** Supabase records it in the signed access token: `amr: [{ method: "passkey", ... }]`, `aal: "aal1"`
   (checked locally against Supabase Auth v2.198: passkeys are a first factor only, so the session stays AAL1).
2. **Authenticator code.** `aal: "aal2"` with an `amr` entry `method: "totp"`.
3. **Recovery code** used in this session. The only thing it may do is set up a new method and save new codes.
4. **Trusted device.** An HttpOnly, Secure, SameSite=Lax cookie `ct_trusted_device`, HMAC-SHA256 signed with
   `TRUSTED_DEVICE_SECRET` over user id + expiry (30 days) + the coach's device epoch. Made only after a code step with
   "Trust this device for 30 days" ticked.

**Fresh check in Profile.** Adding or removing a passkey or the authenticator app, and making new recovery codes, need
a check from the last 10 minutes: a code this server checked (code step or Profile step-up, with the lock-out) or a
passkey sign-in that passed the method check. It is a signed, HttpOnly, session-bound cookie `ct_fresh_proof` (10
minutes), never the JWT's amr time, which a code sent straight to Supabase Auth would move.

**Codes count only when the coach site checked them** (security review 2026-11-28, H1). An AAL2 session made by
sending codes straight to Supabase Auth (which has no per-account limit) is sent back to the code step; only
`verifyCode` (and the Profile step-up `stepUpCode`), with the lock-out below, marks a code session secure.
`/security/check` is for passkey sign-ins only.

1 (and 2, inside the code step) also need the **method check** once per session (`/security/check`): every passkey and authenticator on the
account must have been added through Sovafit (`coach_passkeys`, `coach_security.totp_factor_id`). Supabase lets a
password-only session add a passkey, or enrol an authenticator, on an account that doesn't have one yet; anything not
approved is removed and that sign-in is ended. Passing it sets a session-bound cookie `ct_session_step` (signed, tied
to the token's `session_id`).

Any sign-in older than the coach's `coach_security.epoch_at` (moved by **Sign out everywhere** and the **admin reset**)
no longer counts; that session is signed out.

Otherwise: a coach with nothing set up goes to the set-up (`/security/setup`, SEC2, no skip); a coach with a method goes
to the code step (`/security/verify`, SEC1).

The **first** set-up (a new coach, or after an admin reset) starts with a one-time code sent to the account's email
(Supabase email OTP, the "Magic Link" template), so someone who only has the password can't set two-step up before the
coach does.

Wrong codes (authenticator, recovery or email code) are counted per account. Each try takes a slot in one database
statement before Supabase is asked, so parallel requests can't race past the limit; the 5th wrong code in a row (or a
6th try) locks code entry for 15 minutes. Email codes for the first set-up: at most 3 per 15 minutes.

**Lock-out as a nuisance:** someone with only the password can lock a coach's code entry for 15 minutes on purpose.
Passkey sign-in still works during a lock-out, and a password reset (Forgot password?) ends the intruder's sessions,
so the coach can always get back in and shut them out.
Every wrong code, lock-out, recovery code used, password change, removed method, sign-out-everywhere and admin reset is
logged in `coach_security_events` (service role only).

A recovery code and a password change end every **other** session and trusted device (the epoch moves on, keeping the
session that made the change, and Supabase signs the others out); "Sign out everywhere" ends all of them, this one too.

### Sovafit admins who also coach

Their admin-site authenticator is never removed by the coach site (only the authenticator Sovafit itself approved
is) and never approved by it at runtime: authenticators that existed before this change were approved by the migration.
While an unapproved one exists, a sign-in that used a code only counts when the code was checked on the coach site
against the approved authenticator. In the set-up such an admin can use their existing app: its code proves it. The
admin reset keeps an admin's authenticator for the admin site (the coach site stops trusting it). An admin who lost the
phone with that authenticator needs another owner to remove the factor in Supabase (Authentication → Users → the user →
factors) before they can set up again.

### Where it is enforced (server side)

- `requireCoach()` (`apps/web/src/lib/auth.ts`): the full rule, with the coach's `coach_security` row. Every coach page,
  the coach layout and every coach server action call it (`guard-coverage.test.ts` fails the build otherwise).
- The proxy (`apps/web/src/lib/supabase/middleware.ts`): a quick check without the database on every page request;
  password-only sessions are sent to `/security`.
- The two-step pages and their actions (`apps/web/src/app/security/`) check the verdict themselves: they run before
  the session is secure.

### What is not covered

The database's row-level security doesn't know about this rule (a trusted-device cookie is invisible to it), so someone
with only the password could still read a coach's data **through the Supabase API directly** with their AAL1 token.
Closing that needs the rule in the database itself (for example a custom access-token hook that marks secure sessions,
plus restrictive policies for coach roles). Follow-up, not in this change.

## The database enforces it too

Migration `20261121010000_coach_db_enforcement.sql`. Without it a password-only session could skip the website and
read or change a coach's client data straight through the public API (PostgREST, RPCs, Storage, Realtime) with the anon
key. Now:

- **`coach_secure_sessions`**: one row per Supabase session (`session_id` in the JWT) that passed the rule above. Only
  the website's server writes it (service role, `vouchForSession` in `lib/coach-security/store.ts`): on every secure page
  load when the row is missing or about to run out (`requireCoach`), and right when a session becomes secure (landing on
  a trusted device, the method check, the code step, a new method, "I saved them"). The row carries when the session
  signed in (`auth_at`, newest `amr`) and when the website's proof runs out (`expires_at`: the trusted-device or
  session-step cookie). Sign-out deletes it.
- **The check** (`private.coach_secure_session()`): the JWT's session has a row, not expired, and — after an epoch change —
  it is the kept session or it signed in since. A trigger on `coach_security` deletes the coach's other rows whenever
  the epoch moves (sign out everywhere, recovery code, new password, admin reset).
- **`public.is_coach_of(ws)`** now requires it, so every coach policy and coach RPC closes; `can_read_profile`,
  `coach_save_workout_log` and `update_workspace_name` (hand-written coach checks) do too.
- **A RESTRICTIVE policy `coach_two_step`** on every table with a `workspace_id` (plus `workspace_members`, `profiles`,
  `workspaces` updates and `storage.objects`): no row of a workspace the caller coaches passes without a secure
  session. pgTAP fails if a new workspace table lacks it.
- **Not affected:** clients (including a coach's own client side elsewhere), the service role (Edge Functions, cron) and
  the admin RPCs (`admin_require` already demands AAL2 + `admin_users`).
- **Still open before two-step** (the sign-in pages need them): the coach's own membership row, own profile and avatar,
  own `coach_*` security rows, and the business name.

If coaches suddenly see empty pages, check that the website can write `coach_secure_sessions`
(`SUPABASE_SECRET_KEY`, or the legacy `SUPABASE_SERVICE_ROLE_KEY`, set on the Worker): the page then fails loudly ("vouch for session") rather than showing
nothing.

**Deploying and rolling back.**
- Deploy at a quiet time (no coach mid-session). Apply the migration and the web release together: an old web release
  never vouches for sessions, so with the new database every coach page would fail.
- If the web release is rolled back, roll the database half back too, or switch it off (below). Never leave a web
  release without vouching in front of a database that enforces it.

**Kill switch (no migration):** `update public.app_config set coach_db_two_step = false;` (SQL editor, service role)
makes the database treat every session as secure again; the website's own two-step rule still applies. Use it only in an
emergency (for example the website can't write `coach_secure_sessions`). Set it back to `true` as soon as that is fixed.

## Recovery codes

10 codes like `k7f2-9xqm` (8 characters from a 31-letter alphabet without look-alikes). Only
`HMAC-SHA256(RECOVERY_CODE_PEPPER, "<user id>:<code>")` is stored in `coach_recovery_codes`, which has RLS on and no
policy: no client can read it, not even the owner. The web app touches it only through the service role inside
`apps/web/src/lib/coach-security/store.ts`. Using a code removes the authenticator app (the coach lost it; Supabase only
lets an AAL2 session remove it) and forces a new set-up plus new codes in the same session.

## Environment variables (web Worker)

| Name | What | Local / CI |
| --- | --- | --- |
| `SUPABASE_SECRET_KEY` | Secret (`sb_secret_…`). Used only by `lib/coach-security/store.ts`. The deploy copies it from `STAGING_SUPABASE_SECRET_KEY`. | the local stack's |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy fallback for the above, until the legacy keys are switched off ([supabase-api-keys.md](supabase-api-keys.md)). | the local stack's |
| `TRUSTED_DEVICE_SECRET` | Secret, 32+ characters. Signs both cookies. Changing it signs every trusted device out. | random, `write-local-env.sh` |
| `RECOVERY_CODE_PEPPER` | Secret, 32+ characters. Changing it voids every recovery code. Never rotate casually. | random, `write-local-env.sh` |
| `TURNSTILE_SITE_KEY` | Public. Cloudflare Turnstile widget on sign-in and forgot-password. | `1x00000000000000000000AA` (test, always passes) |
| `TURNSTILE_SECRET_KEY` | Secret. Checked server-side before Supabase is called. A production build refuses sign-in without it. | `1x0000000000000000000000000000000AA` (test) |
| `SUPABASE_AUTH_CAPTCHA` | `on` only once Supabase's own CAPTCHA protection is on (see "Supabase CAPTCHA"). Unset today. | unset |

Make secrets with `openssl rand -base64 32`. Set them on the Worker by hand (they survive deploys):
`printf '%s' "$VALUE" | pnpm --filter web exec wrangler secret put NAME --name caltracker-web-staging`.

## Passkeys: relying party (per environment, permanent)

Supabase Auth holds the passkey settings per project, so each environment has its own:

| Environment | Relying Party ID | Origins |
| --- | --- | --- |
| Local | `localhost` | `http://localhost:3000` |
| Staging project (coach site) | `sovafit.app` (from the coach.sovafit.app cut-over; was `staging.sovafit.app`, before that `staging.caltracker.app`) | `https://coach.sovafit.app`, plus `https://staging.sovafit.app` for the first 7 days (free rollback) |
| Production | decide at go-live (`sovafit.app` lets passkeys work on every subdomain) | `https://coach.sovafit.app` |

Browser tests: the pinned Supabase CLI's sign-in server has no passkeys, so in the normal run the passkey tests in
`coach-signin-security.spec.ts` skip. On GitHub, shard 1 then runs `scripts/ci/passkey-auth.mjs` (a pinned newer sign-in
server on the same stack) and those tests alone, as a required step in which a skip is a failure. Once the CLI brings a
sign-in server with passkeys, delete that step and the script.

The RP ID is a Supabase Auth setting (`webauthn_rp_id`, `webauthn_rp_origins`, `webauthn_rp_display_name` in the
Management API's `/v1/projects/<ref>/config/auth`; dashboard: Authentication -> Passkeys), not app code: the site only
calls `supabase.auth.registerPasskey()` / passkey sign-in, and the browser checks the RP ID against the page's host. The
RP ID must be the page's host or a parent of it, so `staging.sovafit.app` cannot serve coach.sovafit.app: the cut-over
sets it to `sovafit.app`, which covers every subdomain, so a later move (to the apex, or a new subdomain) needs only a
new origin, never another RP ID change.

Changing the RP ID ends every passkey made under the old one (5 passkeys on 3 coach accounts on 29 Nov 2026). The
`coach_passkeys` rows and Supabase's passkey records survive, so the site still counts the passkey as a method
(`hasSecondMethod`): a coach who also has the authenticator app gets the code step as before (the code is the default
whenever `totp_factor_id` is set), then removes the dead passkey and adds a new one in Profile. A coach whose only
method is a passkey gets "Use your passkey", which can no longer succeed: before the change, an admin runs **Reset
two-step sign-in** for them (admin site, the coach's page), so their next sign-in starts set-up. Do not delete
`coach_passkeys` rows by SQL: the Supabase passkey would stay and count as unapproved. Find those coaches first:

```sql
select u.email, count(p.passkey_id) as passkeys
from public.coach_passkeys p join auth.users u on u.id = p.user_id
left join public.coach_security cs on cs.user_id = p.user_id
where cs.totp_factor_id is null group by u.email;
```

**The RP ID can't change later**: every passkey made under one ID stops working under another. Staging passkeys will
not carry over to production.

Local: the pinned Supabase CLI (2.67.1) doesn't know `[auth.passkey]`, so passkeys are off on the default local stack
(its Auth is v2.184 and has no passkeys either; the passkey e2e tests skip themselves there). On GitHub they do run: see
"Browser tests" above. To try passkeys locally, run Auth v2.198+ (`echo -n v2.198.0 > supabase/.temp/gotrue-version` before `supabase start`) and add to the
auth container `GOTRUE_PASSKEY_ENABLED=true`, `GOTRUE_WEBAUTHN_RP_ID=localhost`,
`GOTRUE_WEBAUTHN_RP_DISPLAY_NAME=CalTracker`, `GOTRUE_WEBAUTHN_RP_ORIGINS=http://localhost:3000`. Once the CLI is
upgraded, the same goes in `supabase/config.toml` as `[auth.passkey] enabled = true` and `[auth.webauthn] rp_id …`.

## Hosted settings (staging), applied by hand after review

1. Authentication → Passkeys: enable; RP display name `CalTracker`; RP ID `staging.caltracker.app`; origins
   `https://staging.caltracker.app`. Then check it took: `curl -s https://<staging-ref>.supabase.co/auth/v1/settings -H
   "apikey: <anon key>"` must show `"passkeys_enabled":true`. (While it doesn't, passkey sign-ins are refused.)
   Since the coach.sovafit.app cut-over: RP ID `sovafit.app`, origins `https://coach.sovafit.app`.
2. Authentication → Sign In / Providers → **Allow new users to sign up: off**. Coach creation (admin-coach,
   `inviteUserByEmail`) and invite acceptance (accept-invite, `admin.createUser`) use admin APIs and keep working.
3. Leave Supabase's own **CAPTCHA protection off for now** (see "Supabase CAPTCHA" below for when and how to turn it
   on). Today Turnstile is checked by the coach website itself, which someone calling Supabase Auth directly skips.
4. Cloudflare → Turnstile: add a widget for `staging.caltracker.app` (managed mode). Put its keys on the web Worker as
   `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
5. Web Worker secrets: `SUPABASE_SECRET_KEY` (staging's; set by the deploy from `STAGING_SUPABASE_SECRET_KEY`, legacy fallback `SUPABASE_SERVICE_ROLE_KEY`), `TRUSTED_DEVICE_SECRET`, `RECOVERY_CODE_PEPPER`.
6. Authentication → Attack protection → **Prevent use of leaked passwords: on** (Pro plan).
7. Authentication → Emails → **Secure email change** (asks both the old and the new address): **on**, so a password
   alone can't move the account to an attacker's email (which would also redirect the set-up code).
8. Authentication → Emails → **Email OTP length**: between 6 and 10 digits (the coach site accepts 6–10).
9. Authentication → Emails → **Magic Link** template: subject `Your CalTracker code`, body with the code
   (`{{ .Token }}`), as in `supabase/templates/magic-link.html`. The first set-up sends it. Check the email rate limit
   (Authentication → Rate limits) allows it.

All of 4–5 must be in place before the change deploys: without `TURNSTILE_SECRET_KEY` the staging build refuses
password sign-ins, and without the service role key no coach can finish the set-up.

## Supabase CAPTCHA (product owner step, not done yet)

Security review M1: the website's Turnstile check can be skipped by calling Supabase Auth's API directly with the
public key (`/auth/v1/token?grant_type=password`, `/auth/v1/recover`). Only Supabase's own CAPTCHA closes that. The
code is ready: the coach sign-in, forgot-password and the admin sign-in pass the widget's token to Supabase as
`captchaToken` once the Worker var `SUPABASE_AUTH_CAPTCHA=on` is set (a Turnstile token works once, so the website then
stops checking it itself and leaves it to Supabase).

**Do not turn it on until these also send a token** (each would stop working the moment it is on):
- the iPhone app's client sign-in and password reset (it has no widget yet: add Turnstile in a WebView/invisible mode,
  or move client sign-in behind an Edge Function);
- the coach set-up's email code (`sendSetupEmailCode`, `signInWithOtp`) and the Profile password re-check
  (`changePassword`, `signInWithPassword`) on the coach site.

When they do, at a quiet time and together:
1. Supabase -> Authentication -> Attack Protection -> **Enable CAPTCHA protection**: provider Turnstile, secret = the
   Turnstile secret key (one widget must list every hostname that sends tokens: `coach.sovafit.app`,
   `admin.sovafit.app`).
2. Web and admin Workers: `SUPABASE_AUTH_CAPTCHA=on` (Worker var or secret), then redeploy or wait for the next deploy.
3. Check: a sign-in on both sites works; `curl` to `/auth/v1/token?grant_type=password` without a token is refused.
Either step alone refuses every website sign-in; roll back by undoing both.

Until then: a Cloudflare rate-limit rule on POSTs to `/sign-in` and `/forgot-password` on both hosts, and tight
Supabase Auth rate limits (Authentication -> Rate limits).

## Cookies and browser headers

- Supabase session cookies (both sites): Secure (except `http://localhost`), SameSite=Lax, 30 days on the coach site
  and 12 hours on the admin site (`packages/shared/src/auth/session-cookies.ts`). Not HttpOnly: the in-page Supabase
  client (passkeys, authenticator set-up, uploads, Realtime) reads them. The two-step cookies above are HttpOnly.
- A nonce-based Content-Security-Policy is written per request by each site's `proxy.ts`
  (`packages/shared/src/auth/csp.ts`), **report-only** for now: browsers block nothing and send what it would block to
  `/csp-report` on each site, which writes one `csp-report {...}` line to the Worker logs (Cloudflare -> Workers ->
  the worker -> Logs). After a week on staging with no unexpected reports (Turnstile, PostHog, Supabase images, YouTube),
  change `CSP_HEADER` to `Content-Security-Policy`. `frame-ancestors 'none'` stays enforced from `next.config.ts`.
- Permissions-Policy turns off camera, microphone, location, payment, USB and similar; passkeys stay allowed.
- Cloudflare (dashboard): turn on **Always Use HTTPS** and **Minimum TLS 1.2** for the sovafit.app zone.

## Admin reset

Coach page → Two-step sign-in → **Reset two-step sign-in** (owners, two-step sign-in). The admin-coach Edge Function
checks owner + AAL2, then `public.admin_reset_two_step` bumps the epoch (every session of the coach stops counting on
the coach site), clears recovery codes, approved passkeys, trusted devices and any lock-out, deletes the coach's
Supabase sessions (`auth.sessions`; if the hosted database refuses that, the reset still goes on and says so: the
coach is still locked out of the coach site, and their access token expires within an hour) and writes the audit row
(`reset_two_step`); then the authenticator factors (not an admin's) and passkeys are removed from Supabase Auth. The
password is not touched; the coach sets two-step up again, starting with the email code, at their next sign-in.

## Coach host (coach.sovafit.app)

The coach site moved from staging.sovafit.app to coach.sovafit.app (`COACH_HOST`, `LEGACY_SITE_HOST` in
`packages/shared/src/invites/universal-links.ts`). Everything that builds an absolute address uses the coach host:
invite emails (`PUBLIC_SITE_URL` on the Edge Functions, set by `_deploy.yml`), the email logo (`EMAIL_SITE_URL`,
`supabase/templates/*.html`), the client app's "Open the coach site" default and the apex redirect.

staging.sovafit.app keeps running on the same Worker: `apps/web/src/proxy.ts` sends every page to the same path and
query on coach.sovafit.app (301 for GET/HEAD, 308 otherwise), but still serves `/invite/*` itself, the
apple-app-site-association file and the public files (email images, privacy, terms). Reason: iPhone builds before 18
only claim staging and the apex, invite emails sent before the cut-over link to staging, and iOS never opens an app
for a link that redirects to another host.

Live settings that are not in code, by hand: before the merge, Supabase Auth redirect URLs (add
`https://coach.sovafit.app/**`, keep staging for 7 days) and Site URL (environments.md, "One-time project setup", step 2); together with the merge,
the passkey RP ID `sovafit.app` with origins coach + staging for 7 days (above). Turnstile needs no change: the widget's
domain is `sovafit.app`, which covers its subdomains, and the site checks the token's hostname against the request's
host. Session, trusted-device and two-step cookies are per host, so every coach signs in again once on
coach.sovafit.app (a form posted from an old staging tab is redirected but lands signed out).

Never add a redirect from coach.sovafit.app back to staging.sovafit.app: browsers keep the staging -> coach 301, so the
two would loop. To roll back, serve the site on both hosts (revert the redirect) instead.
