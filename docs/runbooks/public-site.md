# Public website (sovafit.app)

The marketing site from the approved mockup (`sovafit-ops/mockups/website-final`): home, pricing, features, gyms,
sign-up (request access), about, contact, terms, privacy, refund. It is part of the coach web app (same Worker) and is served
only on the root domain `sovafit.app`. `coach.sovafit.app` and `staging.sovafit.app` are unchanged.

## How it is wired

- `apps/web/src/proxy.ts` asks `lib/marketing/gate.ts` what to do with each root-domain request. Site pages are
  rewritten to `app/marketing/…`; that folder is a 404 by its real path on every host.
- Every other root-domain path (`/sign-in`, `/invite/…`, …) still gets the temporary 307 to `coach.sovafit.app`.
- While the site is hidden, `/privacy` and `/terms` keep serving the older complete legal pages (`app/(legal)`) to
  everyone except previewers; they are also what coach.sovafit.app serves. The site's own Terms and Privacy are final
  and `SITE_LEGAL_FINAL = true`, so once `MARKETING_SITE_PUBLIC` is on, the phone app and the App Store link there get the site's pages.
- The legal pages name who runs Sovafit from `apps/web/src/lib/marketing/legal-identity.ts` (trade name Sovafit
  Technologies, New Delhi, India; `support@sovafit.app` for support and grievances; the named Grievance Officer; Delhi
  courts). Owner decision (20 Dec 2026): the public site shows city only, with no phone, street address, GSTIN or legal
  name line (the legal name appears only in the Grievance Officer line). The full details go on GST invoices only.
  `LEGAL_IDENTITY_IS_PLACEHOLDER` is `false`; `SITE_LEGAL_FINAL` in `gate.ts` is the one switch that makes the site's
  Terms and Privacy replace the existing `/terms` and `/privacy`.
- Prices come from `packages/shared/src/billing/price-book.ts`, which a test keeps equal to the `billing_tiers` seed.
  India (Cloudflare's `CF-IPCountry: IN`) sees rupees with GST and kilograms; `?region=in` / `?region=us` overrides it.
- The three forms (request access, contact, gym plans) email support@sovafit.app through Resend. Order of checks: site
  open to this visitor, fields valid, Cloudflare Turnstile, then a database quota (`take_site_form_quota`): 3 per email
  a day, 5 per visitor an hour and 20 a day, and daily totals of 40 for requests for access and 30 for contact + gym
  plans together (separate, so a flood of one can't close the other). A full daily total shows "We're getting a lot of
  messages right now" and is reported to PostHog as `site_form_busy`; a failed Resend send gives its quota back and is
  reported as `site_mail_failed`. Visitors are counted only as an HMAC of their address keyed with
  `SITE_FORM_IP_SALT`. Nothing is stored.
- `sovafit.app/robots.txt` is answered by the proxy: `Disallow: /` while hidden, `Allow: /` once public.

## Answering form emails

Subjects start with `[Website]`. Reply-To is the address the visitor typed, shown in the body as "not verified":
anyone can type anyone's address. Before replying with anything about an account (or setting one up), check the
person is who they say, e.g. by writing to the address first and waiting for their answer.

## Worker settings (caltracker-web-staging, the production web Worker)

Production only: the apex `sovafit.app` is not routed to the staging Worker (`sovafit-web-staging`, test.sovafit.app),
so staging needs none of these (docs/runbooks/environments.md).

Set these once by hand (Cloudflare dashboard → Workers → caltracker-web-staging → Settings → Variables and Secrets, or
`pnpm exec wrangler secret put NAME --name caltracker-web-staging` from `apps/web`). Do not put them in
`wrangler.jsonc`: a `vars` block there would wipe the variables set in the dashboard on every deploy.

| Name | Type | Value |
|---|---|---|
| `MARKETING_SITE_PUBLIC` | variable or secret | Leave unset (hidden). `true` makes the site public. |
| `MARKETING_PREVIEW_TOKEN` | secret | A long random string, 24+ characters: `openssl rand -base64 32 \| tr -d '/+='` |
| `RESEND_API_KEY` | secret | The Resend key (the same one the Edge Functions use). Set by Deploy production from `PROD_RESEND_API_KEY` on every production deploy. Without it the forms answer "Sending is not working". |
| `SITE_FORM_IP_SALT` | secret | A long random string, 16+ characters (`openssl rand -base64 32`). Without it a production server refuses form sends. Changing it resets the per-visitor counts. |
| `SITE_GST_REGISTERED` | variable, optional | Leave unset until Sovafit has a GSTIN. `true` shows "All prices include GST" (and "incl. GST" in the calculator) to India visitors. |
| `SITE_CHECKOUT_LIVE` | variable, optional | Leave unset until coaches can pay in the app. `true` shows the payment lines (pay by card or UPI AutoPay through Razorpay, cancel or change plans from Settings) instead of "Paid plans open soon. Start free today." |
| `SITE_FORM_FROM_EMAIL` | optional | Sender; default `Sovafit website <invites@sovafit.app>` (sovafit.app is verified in Resend). |

Already set and reused: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (add `sovafit.app` to the Turnstile widget's
hostnames in the Cloudflare dashboard, or the check fails there), `SUPABASE_SECRET_KEY` (the quota call).

The database function ships in `supabase/migrations/20261130030000_site_form_quota.sql` (applied to staging on merge, then to production by Deploy production). Daily totals and limits are
set there; to change them, add a migration that replaces the functions.

## Preview before launch

Open `https://sovafit.app/?preview=<MARKETING_PREVIEW_TOKEN>`. The token is swapped for an httpOnly cookie (two weeks)
and removed from the address; then every site page works in that browser. `?preview=off` forgets it. Previewed pages
send `X-Robots-Tag: noindex, nofollow`, a robots `noindex` meta tag and `Cache-Control: private, no-store`. Changing
the token logs every previewer out.

## Make it public

1. Real photos, the final legal text, the registered business name and address (design playbook, "Before the real site
   goes live"). Without the final legal text, `/privacy` and `/terms` keep showing the existing pages (see above).
   **Go-live steps:**
   - Done in the 20 Dec 2026 PR: identity filled, `LEGAL_IDENTITY_IS_PLACEHOLDER = false`, "(draft)" and the Draft banner removed. `SITE_LEGAL_FINAL = true` (21 Dec 2026 PR); the site's Terms and Privacy replace `/terms` and `/privacy` as soon as `MARKETING_SITE_PUBLIC` is on.
   - Check the business block shows on `/contact`, the legal pages and (once the footer is ported) the site footer.
   - Email and in-app notice to existing users before the new terms apply (the terms promise it), and a reminder of
     the content rules every three months.
   - Publish `sovafit.app/delete-account` and enter it in Play Console › Data safety; update the Play Data safety and
     App Store privacy labels in the same release.
   - **/refund goes public with `MARKETING_SITE_PUBLIC` alone** (it is not in `LEGACY_LEGAL_PATHS`), before `SITE_LEGAL_FINAL`
     is switched on. Read it as live text.
   - The public text does not promise these unbuilt things; add the wording back when each ships: GSTIN entry and emailed
     GST tax invoices (billing PR 7); GST credit notes on refunds; the amount shown before an upgrade is confirmed;
     receipt emails for every payment; an email when a renewal payment fails; cancelling and undoing in Settings ›
     Subscription (today: by email); a three-monthly reminder of the community rules; a postal address in marketing emails.
   - **Promised, so it must exist before go-live:** the content-complaint response times in Terms §17 (24 h acknowledge,
     36 h removal, 2 h intimate images, 3 h government orders) need a real process and an owner.
   - Done in the `SITE_LEGAL_FINAL` PR: the older `app/(legal)/privacy` page (still served on coach.sovafit.app) now says backups are gone when they expire, within 12 months, like the new Privacy page.
   - Billing lane: refund §4 promises a full refund for mistakes, but the code lapses the plan on any full refund.
   - Set `SITE_GST_REGISTERED=true` only when GST invoices are actually being issued.
   - File the Letter of Undertaking before the first USD charge.
   - In PostHog (project settings), confirm "Discard client IP data" is on and retention is 12 months. The privacy page
     says the apps remove the IP before sending and IP location lookup is off; the project setting is the backstop.
   - Client consent on the invite screen (Terms, Privacy and health data) must ship in the app before this text goes
     live: Privacy §4 says "When you join, we show you this policy".
   - `SITE_LEGAL_FINAL` is already true; the items above must be true before `MARKETING_SITE_PUBLIC` is turned on.
2. Set `MARKETING_SITE_PUBLIC` to `true` on the Worker. No deploy is needed: it is read on every request.
3. Check `https://sovafit.app/` in a private window: it shows the site, with no `noindex`.

To hide it again, delete the variable (or set it to anything but `true`).

## Local development

`pnpm --filter web env:local`, then start the dev server with `MARKETING_DEV_HOST=127.0.0.1` and a
`MARKETING_PREVIEW_TOKEN` of 24+ characters, and open `http://127.0.0.1:3000/?preview=<token>`. The coach site stays on
`http://localhost:3000`. Without `RESEND_API_KEY` a development server only logs the email it would send.
The e2e suite does the same (`playwright.config.ts`, `e2e/public-site.spec.ts`).
