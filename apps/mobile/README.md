# Sovafit mobile (Expo)

Client app (iPhone and iPad). Invite only: clients join from their coach's invite link
(`caltracker://invite/<token>`, the `accept-invite` Edge Function makes the account) and are linked to the
coach's workspace. Sign-in has no "Create an account"; "Forgot password?" emails a link that opens the website's
`/set-password` page, then the client signs in on the app.

Expo SDK 58, expo-router. Source is in `src/app` (screens) and `src/lib` (Supabase, claiming, session).
Session storage: AES key in expo-secure-store, encrypted session in AsyncStorage (see `src/lib/secure-storage.ts`).
Deep links: `caltracker://invite/<token>` (join) and `caltracker://auth/confirmed` (email confirmation for accounts
made before sign-up was switched off).

## Setup

```bash
pnpm install
pnpm db:start                        # local Supabase (repo root)
pnpm --filter mobile env:local       # writes apps/mobile/.env.local (simulator: 127.0.0.1)
```

## Tabs

The app has two tabs in this phase. **Today** shows the workouts assigned for today plus a week calendar;
**Workouts** lists the client's workouts, and tapping one opens a read-only detail. There is no Start button yet.

## Install a dev build on your iPhone

We use dev builds on the iPhone, not Expo Go, because Expo Go cannot open `caltracker://` links (invite
and email confirmation). Short version (full steps in "Install on your own iPhone against staging" below):

```bash
pnpm --filter mobile env:production  # production URL + publishable key only; it refuses a secret / service_role key
# or: pnpm --filter mobile env:staging (the separate staging project)
# A Release build must use the database of its update channel (plugins/release-env.js): production values need
# SOVAFIT_UPDATE_CHANNEL=production at prebuild; without it the build asks for channel staging and needs env:staging.
SOVAFIT_UPDATE_CHANNEL=production pnpm --filter mobile exec expo prebuild
# Xcode: open apps/mobile/ios/Sovafit.xcworkspace (named from app.json `name`; after the 2026-11-28 rename run `expo prebuild --clean` once), set Signing & Capabilities -> Team to your Apple ID
pnpm --filter mobile exec expo run:ios --configuration Release --device <udid>
```

A free Apple ID install lasts 7 days; run the last command again to renew it.

## Try it on a real phone (Expo Go, quick look only)

The phone cannot reach `127.0.0.1` on your Mac. Use the Mac's wifi IP (System Settings > Network),
on the same wifi as the phone:

```bash
pnpm --filter mobile env:local 192.168.1.20   # your Mac's LAN IP
pnpm --filter mobile start                    # scan the QR code with Expo Go
```

Local Supabase listens on all interfaces by default, so no further change is needed. Invite an email
from the coach dashboard and open the invite link on the phone (local mail arrives in Mailpit,
http://127.0.0.1:54324). The `caltracker://invite/...` link opens only where the app is installed; in Expo Go use
`exp://<ip>:8081/--/invite/<token>`.

## Install on your own iPhone against staging (free Apple ID)

Expo Go cannot open the app's `caltracker://` invite link, so for real joins against
staging install the app itself from Xcode. A free Apple ID is enough; the install works for 7 days,
then repeat the last step.

1. Xcode -> Settings -> Accounts -> **+** -> sign in with your Apple ID.
2. Plug the iPhone into the Mac, unlock it and tap **Trust**. On the iPhone: Settings -> Privacy &
   Security -> **Developer Mode** -> on (the phone restarts).
3. Point the app at staging (asks for the staging project URL and **publishable** key, `sb_publishable_…`; never a
   secret key). Environments: `docs/runbooks/environments.md`.
   ```bash
   pnpm --filter mobile env:staging      # the staging project (made-up data)
   # pnpm --filter mobile env:production # the real one (what TestFlight builds use)
   ```
4. Build and install a Release build (JS embedded, no Mac needed afterwards). A Release build refuses any database
   but the one of its update channel (`plugins/release-env.js`); a build prebuilt without `SOVAFIT_UPDATE_CHANNEL`
   asks for channel `staging`, so with `env:staging`:
   ```bash
   pnpm --filter mobile exec expo run:ios --configuration Release --device
   ```
   It has the same bundle id as the real app, so it replaces Sovafit on that phone until you reinstall from TestFlight.
   Pick the iPhone from the list. If Xcode reports a signing error, open
   `apps/mobile/ios/Sovafit.xcworkspace`, select the Sovafit target -> Signing & Capabilities ->
   Team = your Apple ID ("Personal Team"), then run the command again.
5. First launch only: iPhone Settings -> General -> VPN & Device Management -> your Apple ID -> **Trust**.
6. Test: invite your own address (e.g. `you+client@example.com`) from https://coach.sovafit.app,
   open the invite email **on the iPhone** (the link opens the app) and join.

Switch back to local with `pnpm --filter mobile env:local` and rebuild.

## Maestro end-to-end tests (iOS simulator, local only, not in CI)

Needs Xcode with an iOS simulator, Maestro 2.x and Java 17 (`brew install openjdk@17`).

```bash
pnpm db:start
pnpm --filter mobile env:local
# Build and install a Release build (JS is embedded; no Metro needed). First build takes minutes.
xcrun simctl boot "iPhone 18 Pro"
pnpm --filter mobile exec expo run:ios --configuration Release --device "iPhone 18 Pro"
# The exercise flows (calendar, log-add-exercise) need the exercise library: pnpm import:exercises
# Run the flows
pnpm --filter mobile e2e
```

`ios/` and `android/` are generated and git-ignored. Rebuild after changing `.env.local` or native config.
Flows create and delete their own test users (`e2e-client@x.com`, `nobody@x.com`) through
service-role helpers in `scripts/e2e-helper.ts`, which read keys from `supabase status`:

```bash
pnpm --filter mobile e2e:invite  <email> <name>   # invite to Demo Coaching
pnpm --filter mobile e2e:confirm <email>          # mark email confirmed
pnpm --filter mobile e2e:cleanup <email>          # delete user and invites
```

`calendar.yaml` signs in as the seed client (`client@demo.local`) and needs the built-in exercises
(`pnpm import:exercises`, for Barbell Squat). It assigns an "E2E Program" through the seed coach and deletes every
"E2E " workout, program and assignment at the end (`assign` and `cleanup-workouts` helper actions).
It checks the Today and Workouts tabs and the calendar. Run just this flow with
`pnpm --filter mobile exec maestro test .maestro/calendar.yaml`.

`pnpm check` (typecheck, lint, test) needs neither Supabase nor a simulator.

## Workout logging flows

Clients start today's workout (Start goes straight to the first set), tick sets (the coach's rest shows as text; there
is no rest timer), and finish to see a summary. Closing the app mid-workout leaves it open: Today's card says how far
along it is, with Continue. A workout left open is finished automatically by a `pg_cron` job in the database.
`log-keyboard-bar.yaml` needs the simulator's on-screen keypad (I/O → Keyboard → Connect Hardware Keyboard off).

New Maestro flows in `.maestro/`:
- `log-workout.yaml`: start, tick sets, finish and see the summary.
- `log-resume.yaml`: leave mid-workout, reopen and resume.
- `log-unplanned.yaml`: log a workout that was not on the calendar.

They need the built-in exercises (`pnpm import:exercises`) and run with the rest through `bash scripts/run-e2e.sh`.

Settings and sign-in flows (no exercises needed):
- `settings.yaml`, `notification-settings.yaml`: Settings (account, Privacy & delete account, notification groups), Back one step at a time.
- `sign-in-checks.yaml`: sign-in field errors, Return to the next field, show/hide password.

## Forms from the coach (build 11)

A form the coach sends shows as a tile at the top of Today (Start, then "2 of 4 sections done · Continue") and opens
`/form/<id>` (also the `form_request` push). One section per screen; every tap is queued on the phone
(`src/lib/form-queue.ts`, AsyncStorage) and sent in order, with the send last, so it works offline. "Saved" shows only
once the server has every tap. Answers are health data: they never go to analytics or logs.
`forms.yaml` covers the whole path (coach "Luca Bravo" and client "Vera Kim" are made and removed by the helper).

## Metrics and Apple Health

Progress › **Metrics** shows six body metrics (weight, body fat, muscle mass, VO2 max, waist, resting heart rate) from
the `metric_entries` view, in the client's units, with "+ Log" to add one and Edit on the client's own entries (their
older weigh-ins too). The old `/progress-detail/body` address redirects there.

**Apple Health** (`@kingstinct/react-native-healthkit`, read only, config plugin in `app.json`): Connect on Metrics
or Settings › Connections › Apple Health shows the explainer and, only on Continue, the iOS prompt for the switched-on metrics. While
connected the app syncs on open and on coming back to the front (`useAppleHealthAutoSync`), using HealthKit anchors
(first sync goes a year back) and `sync_apple_health_metrics` in batches of 500. Readings are saved on the phone before
they are sent, so no signal only delays them. The on/off state lives on the phone under the Progress prefix, so Sign
out forgets it. Devices without HealthKit (Android, older iPads) hide the rows. Pure logic: `src/lib/apple-health-logic.ts`.

Simulator: open the Health app, Browse › Body Measurements › Weight › Add Data, then reopen Sovafit. Maestro:
`metrics-log.yaml` (log, change, delete) and `apple-health.yaml`.
