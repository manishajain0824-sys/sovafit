# Monitoring: errors, crashes and outages

Goal: you hear about a problem before a coach does. Everything here is on a free plan; nothing needs a card.

| What | Where it shows up | Cost |
|---|---|---|
| Website and admin server logs (every request, `console.error` output) | Cloudflare dashboard, Workers Logs | Free: 200,000 log lines a day, kept 3 days |
| Errors on the coach website (crashes, uncaught errors) | PostHog, Error tracking | Free: PostHog's free monthly exception allowance |
| Server errors (server actions, page renders, route handlers, Edge Functions) | PostHog, Error tracking | Same |
| iPhone app JavaScript errors and crash screens (`app:global`, `app:fatal`, `app:rejection`, `app:boundary`): error class, stack, and since 6 Dec 2026 the same `error_kind` and code/status as area reports, and a `fingerprint` hashed from the error class and top in-app frame (file + function), never from the message (no message text, no `extra`) | PostHog, Error tracking | Same |
| iPhone app failures on critical paths (push, Apple Health, sync, photos, auth, lock card, OTA): `reportError(area, error)` in `apps/mobile/src/lib/error-reporting.ts`, `where` = `app:<area>`, never any message text: error class, code/status, a fixed `error_kind` and, since 6 Dec 2026, the same `fingerprint` as crashes (error class + top in-app frame; with no in-app frame, error class + area + `error_code`), never hashed from the message; plus the `push_status` event (permission, registered, build) once per session | PostHog, Error tracking / Activity | Same; capped at once per failure per session and 20 a day per install |
| Site or database down | GitHub issue labelled `outage` (GitHub emails you) + UptimeRobot email | Free |
| Native iPhone crashes (outside JavaScript) | Not yet: see "Next native build" below | Free tier when added |

## What is never sent

Error reports carry only: the error's type (for example `TypeError`), where it was caught (`page:boundary`,
`app:fatal`, `render:clients/[clientId]`, `fn:send-push`), the screen with ids replaced by `[id]`, the stack (code
file names without query strings or phone folders, line numbers, code function names), and which build/update was
running. Never the error's message (it can quote a client's name or a message), never emails, names, message text,
request bodies or query strings. The code that enforces this is `packages/shared/src/analytics/client-error.ts` and
`server-error.ts`, re-checked by `before-send.ts`; the tests in `packages/shared/test/analytics/client-error.test.ts`
prove it.

The "Share anonymous usage statistics" switch (Profile, PR #80) covers error reports too: switched off = nothing is
sent from that person's browser or phone, and server errors for them are not reported. The same error is sent at most
once every 10 minutes per browser or phone (10 a minute in all), and at most once a minute per server instance, so one
broken screen cannot use up the free allowance.

## 1. Cloudflare Workers Logs

Turned on in all four Worker configs (`apps/web/wrangler*.jsonc`, `apps/admin/wrangler*.jsonc`):
`"observability": { "enabled": true, "head_sampling_rate": 1, "redact_query_string": true }`. It takes effect on the
next deploy of each Worker. Query strings are removed from logged URLs (invite tokens, sign-in codes).

To read: Cloudflare dashboard → Workers & Pages → the Worker (`caltracker-web-staging` is the production coach site,
`caltracker-admin` the production admin) → Logs. Filter by `$metadata.level = error` to see failures.

Free plan limit: 200,000 log lines a day across the account, kept 3 days. Today's traffic is a small fraction of that,
so every request is kept (`head_sampling_rate: 1`). If the dashboard ever shows the daily total near 200,000, lower
`head_sampling_rate` (0.5 keeps half) in the production configs. Cloudflare says Workers Logs moves to "Cloudflare
Observability pricing" from 1 December 2026; the Free plan cannot be charged, but re-check the limits on
https://developers.cloudflare.com/workers/observability/logs/workers-logs/ once that change is live. One-year log
retention (DPDP Rule 6) is not covered by 3 days: plan a log export before May 2027.

## 2. PostHog error tracking

Already sending; nothing to install. In PostHog: **Error tracking** (left menu). Each "issue" is one kind of error,
grouped by type and stack. Useful filters: `where` (`page:*` website, `app:*` phone, `action:`/`render:`/`route:`
website server, `fn:` Edge Functions), `app_build`, `ota_update_id`, `ota_channel`, `ota_runtime_version`,
`app_version` (website commit).

Owner setup, once (about 3 minutes, free):
1. PostHog → Error tracking → Settings: leave **exception autocapture off** (our code sends its own, safer reports;
   PostHog's own would be dropped anyway because they copy the message text).
2. PostHog → Error tracking → Alerts (or "Notifications"): add an email alert for **new issue created** to your
   address. That is the "an error happened" email.
3. Optional: a daily digest. PostHog → Insights → new Trends insight on event `$exception`, breakdown by `where`,
   then Subscribe → daily email.

Where it comes from in code:
- Website browser: `apps/web/src/lib/analytics/client.ts` (`reportClientError`), wired in the coach
  `AnalyticsProvider` (uncaught errors and promise rejections) and the error screens `app/error.tsx`,
  `app/(coach)/error.tsx`, `app/global-error.tsx`, `app/(coach)/messages/error.tsx`. Only on signed-in coach pages
  (PostHog does not run on the sign-in page).
- Website server: `apps/web/src/instrumentation.ts` + `src/lib/analytics/server.ts` (thrown server actions, page
  renders and route handlers; Next's redirect/notFound are skipped) and `reportServerError` for handled failures.
- Edge Functions: `supabase/functions/_shared/report-error.ts` (`withErrorReporting`, all functions).
- iPhone app: `apps/mobile/src/lib/error-reporting.ts` (uncaught errors, fatal errors, promise rejections in release
  builds) and the root `ErrorBoundary` in `apps/mobile/src/app/_layout.tsx`, which shows a friendly "Something went
  wrong" screen with "Try again" and "Restart Sovafit". JavaScript only, so it ships with an over-the-air update.
  The boundary always shows that screen and reports `app:boundary` (with `ota_update_id`), also in a downloaded
  over-the-air update's first seconds. What a crash in a new update does (staging drill,
  `~/sovafit-ops/reviews/ota-staging-rehearsal.md`, 2026-11-30; expo-updates marks an update good as soon as its
  first screen draws):
  - **After the first screen drew** (almost every screen crash: the spinner or sign-in screen is already up): no
    rollback. The crash screen and an `app:boundary` report, on every launch, until a fixed update or
    `eas update:rollback` is published (fix forward, `docs/runbooks/ota-updates.md`). Phones need two opens: the
    first downloads the fix, the next runs it. (#87 re-threw these to force a rollback; the drill showed that only
    caused a silent crash on every launch, so it was removed.)
  - **Before the first screen** (e.g. a throw while the JS loads): expo-updates marks the update failed and starts
    the previous update (or the build's own JS) in the same launch, and never uses the failed one again. The global
    handler calls `reportAppError('app:fatal')`, but the usage-statistics answer is not loaded yet, so the event only
    waits in memory and is lost when the app closes. Expect nothing in PostHog for these; watch `app_opened` by
    `ota_update_id` instead.
  Staging builds have no PostHog key, so they send nothing.

Stacks from the website and the app are minified (no source maps uploaded yet). They still group correctly; to read
them as source code later, upload source maps with PostHog's free CLI (website: after `cf:build`; app: after
`eas update`).

## 3. Outage alerts

### GitHub check (in the repo)

`.github/workflows/uptime.yml` runs every 5 minutes and checks:
- https://coach.sovafit.app/sign-in, https://admin.sovafit.app/sign-in, https://sovafit.app (any 2xx or 3xx is fine)
- production Supabase: `/auth/v1/health` and a zero-row read of `app_config` through the data API (must be 200)

A check must fail twice, 90 seconds apart, before it counts. Then one issue labelled `outage` opens and GitHub emails
you. While it stays down only the issue's text is updated (no email per run). When everything answers again the
workflow comments and closes the issue (one more email).

Needs, once: the repository variable `PROD_SUPABASE_PUBLISHABLE_KEY` set to the production publishable key
(`sb_publishable_…`, public by design: it ships in the website and the app). GitHub → Settings → Secrets and
variables → Actions → Variables → New repository variable. Without it the database checks are skipped with a warning.
Also make sure GitHub → your profile → Settings → Notifications → "Issues" emails are on for this repo (Watching).

The repo is public, so the issue says only which check failed, its status code and the time (no addresses or error
text).

Limits to know: GitHub can start scheduled runs late (5-15 minutes at busy times) or skip some, and the check runs on
GitHub, so it cannot tell you when GitHub itself is down. That is why the external monitor below matters.

**Monthly keep-alive:** GitHub switches off scheduled workflows in a public repo after 60 days with no commits (it
emails a warning first). Any merged pull request resets the clock. Once a month (first Monday is easy to remember):
GitHub → Actions → Uptime, check that the latest run is minutes old; if it says "This scheduled workflow is disabled",
press **Enable workflow**. UptimeRobot keeps watching meanwhile.

### UptimeRobot (outside GitHub): owner setup, 5 minutes, free

1. Go to https://uptimerobot.com → Sign up (free plan: 50 monitors, 5-minute checks, email alerts). Use the main
   Sovafit Gmail and turn on two-step sign-in (Settings → Security).
2. **New monitor** → type **HTTP(s)** → Friendly name `Coach site` → URL `https://coach.sovafit.app/sign-in` →
   interval 5 minutes → alert contact: your email (added automatically) → Create.
3. Repeat for `Admin site` → `https://admin.sovafit.app/sign-in` and `Root domain` → `https://sovafit.app`.
4. Database: New monitor → **HTTP(s)** → `Database` → URL
   `https://vfjnnofocxbpnhwpvkva.supabase.co/auth/v1/health?apikey=<production publishable key>` (the
   `sb_publishable_…` key, public by design; Supabase accepts it as a URL parameter, so no custom headers are
   needed, which the free plan may not offer). It must answer 200.
5. Optional: in the UptimeRobot phone app, turn on push notifications for faster alerts than email.

Better Stack (https://betterstack.com/uptime) free plan works the same way (10 monitors, 3-minute checks, email) if you
prefer it; set up the same four URLs.

### When an outage issue opens

1. Open the URL in the issue yourself. If it loads, it was a short blip; the issue will close on the next run.
2. Website or admin down: Cloudflare dashboard → the Worker → Logs (errors) and Deployments. If it started right after
   a deploy, roll back: Deployments → previous version → Rollback (or see `docs/runbooks/environments.md`).
3. Database down: https://status.supabase.com, then the Supabase dashboard (is the project paused? free projects pause
   after a week without activity; the keep-alive should prevent that).
4. Write down what happened and when in the issue before it closes.

## 4. Next native iPhone build: Sentry (plan, not added yet)

Why it needs a build: Sentry's crash handler is native code (it catches crashes outside JavaScript, like memory
kills and native module crashes), so it cannot ship over the air. The PostHog reporting above covers JavaScript errors
until then.

Plan for the next TestFlight build (build 20 or later):
1. Owner: create a free Sentry account (Developer plan: 5,000 errors a month, 1 user) at https://sentry.io, project
   type **React Native**, name `sovafit-ios`. Create an auth token (Settings → Auth Tokens, scopes `project:releases`,
   `project:write`) and store it as `SENTRY_AUTH_TOKEN` in the `ios-testflight` environment secrets and in the Mac's
   keychain for local builds. Give Claude the DSN (public by design).
2. `npx expo install @sentry/react-native`; add the `@sentry/react-native/expo` plugin to `app.config.ts` (org,
   project) and wrap Metro with `getSentryExpoConfig` so source maps and native debug symbols upload during the build.
   This changes the fingerprint, so it must ride on a new build, never an over-the-air update.
3. `Sentry.init` in `apps/mobile/src/app/_layout.tsx`, before anything else:
   - `dsn`, `environment` = update channel, `release` = `ios@<version>+<build>`, `dist` = build number;
   - tags `ota_update_id`, `ota_runtime_version`, `ota_channel` (from `expo-updates`), as PostHog has today;
   - privacy: `sendDefaultPii: false`, `attachScreenshot: false`, `attachViewHierarchy: false`, no session replay,
     `beforeSend` that clears `event.message`, each exception's `value`, breadcrumbs' `message`/`data`, and request
     URLs' query strings (the same rules as `client-error.ts`: type and stack only), `beforeBreadcrumb` dropping
     console and navigation breadcrumbs with params;
   - respect the usage-statistics switch: skip `init` while the answer is unknown or off (reuse
     `watchUsageSharing`), and call `Sentry.close()` when it is switched off.
4. Upload EAS Update source maps with `npx sentry-expo-upload-sourcemaps dist` in `scripts/publish-update.sh`, so
   over-the-air updates get readable stacks too.
5. Keep the root `ErrorBoundary` (it shows the friendly screen); have it also call `Sentry.captureException`.
   Keep PostHog error reports for one build in parallel, then decide whether to drop the PostHog JavaScript reports.
6. Alerts: Sentry → Alerts → "A new issue is created" → email. Add "crash-free sessions below 99%" once there is
   enough traffic.
7. Update the privacy policy's processor list (Sentry, US) before the build ships, and `PrivacyInfo.xcprivacy`
   (crash data, not linked to identity, not used for tracking).

Free alternative to compare at that time: PostHog's own native crash capture (`@posthog/react-native-plugin`, also
a native build), which keeps everything in one tool and one processor.

## API 5xx and memory alerts (free options, checked 15 Dec 2026)

Spike on 15 Dec 2026: many pg_cron jobs fired together on :00/:15/:30/:45. Jobs are now staggered
(`supabase/migrations/20261215600000_stagger_cron_jobs.sql`; the table of old and new minutes is in its header). Add a
new job on an unused minute, never on a quarter-hour mark, and keep every schedule unique.

Plainly: **on the Supabase free plan there is no automatic alert for API 5xx errors or database memory/CPU.** What
exists, all free:

| Need | Option | Automatic? |
|---|---|---|
| See API 5xx rate | Supabase dashboard → Reports → API Gateway (status-code chart) and Logs → API Edge Logs, filter `status >= 500` | No, look by hand |
| See memory and CPU | Supabase dashboard → Reports → Database (memory, CPU, connections) | No, look by hand |
| Slow or stuck jobs | Daily health check (`health-check`, 06:40 UTC): flags a cron job that stopped succeeding or fell behind its schedule; read it in the admin app | Yes, once a day |
| Site or database down | UptimeRobot + the existing `outage` GitHub issue (table above) | Yes |

Routine: after any release, and whenever a coach reports slowness, open Reports → API Gateway and Reports → Database
for the last 24 hours (about 2 minutes). Supabase's own emails for project resource problems go to the project owner's
address; they are not configurable on the free plan, so do not rely on them. Metric-based alert rules would need a paid
plan or an external service, so none is set up; adding a scheduled GitHub Actions job to poll is not allowed.
