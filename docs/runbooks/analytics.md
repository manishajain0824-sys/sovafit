# Usage analytics (PostHog)

Spec: `docs/superpowers/specs/2026-11-07-usage-analytics-design.md`. Sign in at https://us.posthog.com → **Dashboards**.

## The four dashboards
- **CalTracker · Activity** — weekly active coaches/clients, "Gone quiet" (no activity 7+ days), last seen for everyone, new/returning/dormant, notifications opened.
- **CalTracker · Tasks** — per job: started, finished, gave up, finished %, typical taps, seconds, back presses and errors; where people give up; taps per set when logging workouts. High taps, many backs or a low finished % mean the job is hard.
- **CalTracker · Friction** — rage taps/clicks, dead clicks, error messages and slow screens over time and by screen; exercise searches that found nothing (add or rename those exercises); quick undos.
- **CalTracker · Join-up** — client: invite opened → joined → first workout; coach: first visit → first client invited; invites per week.

Charts hide internal accounts (person property `internal = true`). Which addresses count as internal is configuration, not code: a comma-separated list of addresses in `ANALYTICS_INTERNAL_EMAILS` (web Worker secret, server-only) and, for the phone, `EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES`: SHA-256 hashes of the lower-cased addresses, comma separated. The phone value ends up inside the app, so it holds hashes only, never addresses; the app hashes the signed-in email and compares. One hash: `printf '%s' 'owner@example.com' | tr '[:upper:]' '[:lower:]' | shasum -a 256 | cut -c1-64`. `pnpm --filter mobile env:production` hashes `ANALYTICS_INTERNAL_EMAILS` (or the Keychain item `caltracker-analytics-internal-emails`) for you. An entry also matches its `+tag` variants (list the address without the tag). Unset means nobody is internal. The production deploy also writes the web list's SHA-256 hashes to the database (`public.replace_analytics_internal_hashes`, service role only; `20261201100000_analytics_internal_flag.sql`), so coach pages filled in the browser (the shell pages, `apps/web/src/app/(coach-shell)`) learn `internal` from `public.analytics_internal()`, which answers only about the signed-in user's own email. The list itself is never readable by anyone signed in. PostHog knows people by their internal user id only: no names or emails. Tables filter in their SQL; trend charts use PostHog's "Filter out internal and test users" setting.

## Privacy controls (privacy policy)

**Usage statistics switch.** "Share anonymous usage statistics" on the coach website (Profile → Privacy) and in the
iPhone app (Profile → Privacy). On for everyone until they switch it off. Saved in the account (`public.privacy_prefs`,
no row = on; only the person sees or changes their row, through `set_share_usage`), so it follows them to every
device:
- Website: a coach who switched it off never starts PostHog; switching off on the page stops it at once
  (`opt_out_capturing`, remembered by the browser). Code: `apps/web/src/lib/analytics/client.ts`.
- iPhone: read at every sign-in and launch (the phone's copy first, then the account's); nothing is sent until it is known, then applied with the SDK's
  `optOut()`, which the SDK keeps across launches. JavaScript only, ships by OTA. Code: `apps/mobile/src/lib/usage-sharing*.ts`.
- Server error events (website server actions, Edge Functions) read the switch with the person's own token first:
  off = nothing is sent; unreadable (network, expired session) = sent without their id or session.
- People who switched it off (support question): `select count(*) from privacy_prefs where not share_usage;`

**IP addresses.** Our SDK setup sends no IP-derived data: every event drops `$ip` and carries `$geoip_disable: true`
(no city/country lookup), and posthog-js also has `property_denylist: ['$ip']` (its old `ip: false` option no longer
does anything). PostHog still sees the address the request came from, so the project setting must be on as well:
**owner (or Claude in Chrome with the owner signed in) — once per project:** PostHog → Settings → Project → General
(Product analytics / "IP data capture") → **Discard client IP data** → on, Save. Check it after creating any new
PostHog project (staging and production).

## Re-run or change the dashboards
The script finds dashboards and charts by name and updates them, so it is safe to re-run:
```bash
POSTHOG_PERSONAL_API_KEY=$(security find-generic-password -s caltracker-posthog-personal-key -w) \
POSTHOG_PROJECT_ID=719335 pnpm posthog:dashboards
```
The personal key (Keychain `caltracker-posthog-personal-key`) has Product analytics, Events/people and Setup & data management write. It cannot change project settings, so the internal-users filter is set by hand: Settings → Project → Product analytics → **Filter out internal and test users** → person property `internal` is not `true`, tick **Enable by default**.

## Keys
- Project key (public, write-only) in GitHub secret `STAGING_POSTHOG_KEY` (web build) and Keychain `caltracker-posthog-staging-key` (phone build via `pnpm --filter mobile env:production`).
- Never paste the personal key in chat or commit it.
