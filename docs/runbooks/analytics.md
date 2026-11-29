# Usage analytics (PostHog)

Spec: `docs/superpowers/specs/2026-11-07-usage-analytics-design.md`. Sign in at https://us.posthog.com → **Dashboards**.

## The four dashboards
- **CalTracker · Activity** — weekly active coaches/clients, "Gone quiet" (no activity 7+ days), last seen for everyone, new/returning/dormant, notifications opened.
- **CalTracker · Tasks** — per job: started, finished, gave up, finished %, typical taps, seconds, back presses and errors; where people give up; taps per set when logging workouts. High taps, many backs or a low finished % mean the job is hard.
- **CalTracker · Friction** — rage taps/clicks, dead clicks, error messages and slow screens over time and by screen; exercise searches that found nothing (add or rename those exercises); quick undos.
- **CalTracker · Join-up** — client: invite opened → joined → first workout; coach: first visit → first client invited; invites per week.

Charts hide internal accounts (person property `internal = true`). Which addresses count as internal is configuration, not code: a comma-separated list of addresses in `ANALYTICS_INTERNAL_EMAILS` (web Worker secret, server-only) and, for the phone, `EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES`: SHA-256 hashes of the lower-cased addresses, comma separated. The phone value ends up inside the app, so it holds hashes only, never addresses; the app hashes the signed-in email and compares. One hash: `printf '%s' 'owner@example.com' | tr '[:upper:]' '[:lower:]' | shasum -a 256 | cut -c1-64`. `pnpm --filter mobile env:production` hashes `ANALYTICS_INTERNAL_EMAILS` (or the Keychain item `caltracker-analytics-internal-emails`) for you. An entry also matches its `+tag` variants (list the address without the tag). Unset means nobody is internal. PostHog knows people by their internal user id only: no names or emails. Tables filter in their SQL; trend charts use PostHog's "Filter out internal and test users" setting.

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
