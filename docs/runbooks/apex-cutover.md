# Cut-over: coach site from staging.sovafit.app to sovafit.app

Product owner decision (28 Nov 2026): the coach site lives at **https://sovafit.app** (not app.sovafit.app). The old
address **https://staging.sovafit.app** stays on the same Worker and answers every page with a **301** to the same
path and query on sovafit.app, so invite and reset emails already sent, bookmarks and iPhone builds 14–16 keep working.
Nothing moves in the database: same Supabase project (`vfjnnofocxbpnhwpvkva`), same accounts, same data.

The address is written once, `SITE_URL` in `packages/shared/src/site/site.ts`; `scripts/site-config.unit.test.ts` fails
if the wrangler routes or the deploy workflow disagree with it.

## Where things stood before (checked 28 Nov, read-only)

- `sovafit.app` and `staging.sovafit.app` are both custom domains of Worker `caltracker-web-staging` already. The root
  domain served `/privacy` and `/terms` and sent everything else to staging with a 307 (not cached by browsers, so it
  can't get stuck). `www.sovafit.app` has no DNS record. Zoho mail records (MX, SPF, DKIM, DMARC) are not touched by
  anything here: Workers custom domains only add the hosts' own records.
- Supabase Auth: Site URL `https://staging.sovafit.app`; redirect URLs `https://staging.sovafit.app/**`,
  `caltracker://**`, `https://staging.caltracker.app/**`; passkeys on, **RP ID `staging.sovafit.app`**, origin
  `https://staging.sovafit.app`.
- Passkeys on the account (auth.webauthn_credentials): Luis 1 (Apple Passwords, added 28 Nov, never used), Pump Daddy 2,
  Smoke Coach 2. Luis and Pump Daddy also have an authenticator app.

## 0. Before merging (product owner, 1 minute, harmless)

Supabase Dashboard → project **caltracker-staging** → **Authentication** → **URL Configuration** → **Redirect URLs** →
**Add URL** → `https://sovafit.app/**` → **Save URLs**. Keep every URL already there (`https://staging.sovafit.app/**`,
`caltracker://**`, and `https://staging.caltracker.app/**` until 7 Jan 2027).

(Needed first: after the merge, new coach invites ask Supabase to return to `https://sovafit.app/set-password`.)

## 1. Merge the PR at a quiet time (no coach mid-session)

Deploys by itself (CI, then **Deploy staging**):

- Edge Function secret `PUBLIC_SITE_URL` = `https://sovafit.app` (set by the workflow from its `SITE_URL`): new client
  invites and coach invites link to the root domain. No hand step.
- Web Worker: sovafit.app serves the whole coach site; staging.sovafit.app redirects (301, kept for 1 hour by browsers).
  Both custom domains already exist, so **no Cloudflare DNS or dashboard step**.
- Admin site, migrations (none pending): unchanged.
- Smoke tests now run against https://sovafit.app, plus a new check that the old address redirects with path and query.

## 2. Right after the deploy is green (product owner, 2 minutes)

Do both together; until they are done, passkey sign-in fails (password + code still works).

1. **Authentication** → **URL Configuration** → **Site URL** → `https://sovafit.app` → **Save changes**.
   (Password-reset and invite emails build their link from it.)
2. **Authentication** → **Passkeys** (if not in the side bar: **Sign In / Providers** → **Passkeys**) → **Relying Party
   ID** `sovafit.app` → **Relying Party Origins** `https://sovafit.app` → display name stays `Sovafit` → **Save**.

`sovafit.app` is the final RP ID: it is the registrable domain, so passkeys made under it work on the root domain and
on any subdomain, and the site never has to break passkeys again.

**What Claude can do instead, with the tokens it already has** (only when the product owner says so):

- Steps 0 and 2 with the Supabase management token in the Mac's Keychain (`sovafit-supabase-access-token`, expires
  ~28 Dec): `PATCH https://api.supabase.com/v1/projects/vfjnnofocxbpnhwpvkva/config/auth` with `uri_allow_list`,
  `site_url`, `webauthn_rp_id`, `webauthn_rp_origins`, then read it back with `GET` to confirm.
- Re-run the deploy or the smoke tests: `gh workflow run deploy-staging.yml --ref main -f action=deploy`.
- Check the hosts: `curl -sI https://staging.sovafit.app/sign-in?x=1` → `301`, `location: https://sovafit.app/sign-in?x=1`.

No GitHub secret changes are needed (the site address is not a secret).

## 3. Test checklist (in a private window, then on a phone)

- [ ] `https://staging.sovafit.app/clients?x=1` lands on `https://sovafit.app/clients?x=1` (then sign-in).
- [ ] `https://sovafit.app/privacy` and `/terms` open without signing in.
- [ ] Sign in at https://sovafit.app with password + **authenticator code** (test coach, then Pump Daddy).
- [ ] Profile → Security → **Add passkey**, sign out, **Sign in with passkey** works.
- [ ] Forgot password → email arrives → link opens `https://sovafit.app/auth/confirm…` → Continue → new password.
- [ ] An old reset/invite email (sent before the cut-over, still valid) opens via the redirect.
- [ ] Invite a test client from the coach site: email link is `https://sovafit.app/invite/…`; accept it on the iPhone
      (the page hands over to the app); the client signs in in the app.
- [ ] Admin: https://admin.sovafit.app sign-in + code; resend a coach invite → link goes to sovafit.app.
- [ ] iPhone app (build 16): "Open the coach site" opens staging, which redirects to sovafit.app; Privacy/Terms open.

## What Luis notices (tell him in one short message)

- Use **https://sovafit.app** from now on (old links and bookmarks still work).
- He signs in **once** more on each browser: email, password and his **authenticator code** (the old address's
  sign-in and "trust this device" cookies belong to the old address). His password, authenticator app and recovery
  codes are unchanged.
- His **passkey** (added 28 Nov under the old RP ID, never used) **stops working**: no browser will offer it on
  sovafit.app. After signing in: Profile → Security → **Add passkey** again, and remove the old "Apple Passwords" entry.
- His clients notice nothing: the iPhone app talks to Supabase, not to the website.

## Risks

- **Passkeys break at step 2** for everyone (3 coaches, all with another way in: Luis and Pump Daddy have an
  authenticator, the smoke test uses its authenticator). Nobody is locked out; they re-add the passkey.
- **Gap between step 1 and step 2**: passkey sign-in fails and reset emails briefly point at staging (which redirects).
  Keep it to minutes.
- **Forgetting step 0**: new coach invites would fall back to the Site URL (still works through the redirect).
- **Rollback loop**: browsers remember the 301 for up to an hour. If the old release (which sent sovafit.app to
  staging) came back, those browsers would bounce between the two for that hour. Prefer fixing forward.

## Rollback

- **Settings only** (sign-in trouble): Site URL back to `https://staging.sovafit.app` is safe any time (the redirect
  covers it). The RP ID: put back `staging.sovafit.app` only together with rolling the Worker back (passkeys made under
  `sovafit.app` in the meantime would then break).
- **Website**: Cloudflare → Workers & Pages → `caltracker-web-staging` → **Deployments** → previous version →
  **Rollback** (or revert the PR). Then Edge Function secret: `supabase secrets set --project-ref vfjnnofocxbpnhwpvkva
  PUBLIC_SITE_URL=https://staging.sovafit.app` (a revert's deploy does this itself). Mind the 1-hour loop above.
- Data is never at risk: nothing here writes to the database.
