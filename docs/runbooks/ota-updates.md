# Over-the-air updates (EAS Update)

From build 19 the iPhone app can get fixes without a new TestFlight build: we publish the new JavaScript and images to
Expo (EAS Update), and phones download them quietly. Builds are still made on this Mac
(`~/sovafit-ops/testflight/build-upload.sh`), not on EAS Build ("Using EAS Update without EAS Build" in Expo's docs).

## How it behaves on a phone
- Every cold start the app asks Expo for a newer update for its channel and runtime version, but never waits for the
  answer: it opens straight away with what it already has (`fallbackToCacheTimeout: 0`). A new update downloads in the
  background and is used from the **next** cold start. When the app comes back to the foreground it checks again, at
  most every 6 hours (`src/lib/ota-updates.ts`). No prompts, no reloads under the person.
- If a downloaded update crashes before its first screen has drawn (e.g. while the JS loads), expo-updates marks it
  bad and goes back to the previous good update (or the JS built into the app) in the same launch. Its `app:fatal`
  report is usually lost: so early, the usage-statistics answer is not loaded yet and the app closes first. A screen
  that throws after the first screen drew (even one second in) is **not** rolled back (the update already counts as
  good): the app shows the "Something went wrong" crash screen and reports `app:boundary` with the `ota_update_id`,
  on every launch, until a fixed update or a rollback is published (fix forward; see "Rolling back" and
  `docs/runbooks/monitoring.md`). That is why updates go to staging first. PostHog's `app_opened` carries
  `ota_update_id` (`embedded` for the build's own JS) and `ota_channel`, so a problem can be traced to the update
  that shipped it; a rollback shows as phones staying on the earlier `ota_update_id`. `ota_update_failed` (`kind`:
  `check` or `download`, from expo-updates' `useUpdates()`)
  counts failed checks and downloads; the error text stays on the phone.
- **Channel**: TestFlight builds ask for `production` (build-upload.sh prebuilds with `SOVAFIT_UPDATE_CHANNEL=production`;
  `plugins/with-update-channel.js` writes it into `Expo.plist`). Any other build (`expo run:ios`, a local Release) asks
  for `staging`. Channel `production` reads branch `production`, `staging` reads branch `staging`.
- **Runtime version = fingerprint** (`runtimeVersion: { policy: "fingerprint" }`). Expo hashes everything native: native
  packages and their versions, `modules/`, `targets/` (the lock-screen widget, via `fingerprint.config.js`), config
  plugins, permissions and the rest of the app config (not the version or build number). An update only reaches builds
  with the same hash, so JS that needs a native change can never land on a build without it. We chose this over
  `appVersion` because we bump only the build number (the version stays 1.0.0): with `appVersion` every build would
  share one runtime and a JS update could reach a build missing the native code it calls, crashing it. The cost: after
  any native change, older builds stop getting updates until people install the new build (that is the safe outcome).
  Two things keep the hash the same on the build Mac and where `eas update` runs: `platforms` is stated in
  `app.config.ts` (Expo would otherwise add "web" only when pnpm's shims make react-dom visible), and
  `fingerprint.config.js` leaves out `package.json` scripts. A build's hash is in
  `Sovafit.app/EXUpdates.bundle/fingerprint`; `npx expo-updates fingerprint:generate --platform ios` prints the
  checkout's.
- Off until the EAS project exists: with no `extra.eas.projectId` in `app.json`, `app.config.ts` sets
  `updates.enabled: false` and prints a line, so builds still work.

## When an update is allowed, and when it needs a build
OTA is fine for **JS and images only**: screens, wording, styles, logic in `src/` and `packages/shared`, bundled
images and fonts already loaded from JS, bug fixes in our code.

A new TestFlight build is needed for anything native. The fingerprint changes and the update would not reach old
builds anyway, but plan for a build when you:
- add, remove or upgrade a package with native code (any `expo-*`, `react-native-*`, HealthKit, PostHog's native
  parts), or upgrade Expo / React Native;
- change `modules/`, `targets/` (lock-screen widget) or `plugins/`;
- change permissions or their wording, `Info.plist`, entitlements, associated domains, URL schemes, push settings;
- change the app icon, splash screen, app name or bundle id;
- change anything in `app.json` / `app.config.ts` other than `version` and `ios.buildNumber`. The whole app config is
  hashed, `extra` included: even a new `extra` value changes the fingerprint.
Database changes still go through migrations; an update must work with the database the build already uses.

**Apple (App Review Guideline 2.5.2, and the developer agreement section 3.3.1(B))**: interpreted code may be
downloaded only if it does not change the app's primary purpose, add features that bypass review, or create a store or
platform for other code. Bug fixes and improvements to existing features are fine; a significant new feature should
go out in a build so it is reviewed.

## Setup once (after the Expo account exists)
In `apps/mobile`, signed in to Expo (`npx -y eas-cli@27.11.0 whoami` shows the account):
```bash
npx -y eas-cli@27.11.0 init                 # owner "sovafit" (set in app.json); writes extra.eas.projectId into app.json
npx expo config --type public | grep -A8 updates   # shows enabled true and url https://u.expo.dev/<projectId>
npx -y eas-cli@27.11.0 channel:create production   # each channel points at the branch of the same name
npx -y eas-cli@27.11.0 channel:create staging
npx -y eas-cli@27.11.0 channel:list
```
Commit the `app.json` change, then make build 19 from that commit. Builds made before the project id was set have
updates off and never receive any.

## Testing flow: staging first, then production
1. Merge the fix to `main` (or check out the commit to ship) and run `npx -y pnpm@10.34.9 install --frozen-lockfile`.
   The update must come from the same native state as the build (same lockfile, same `modules/`, `targets/`,
   `plugins/`), or the fingerprint will not match and nobody gets it.
2. `pnpm --filter mobile update:staging "Fix the rest timer label"`. The script (`scripts/publish-update.sh`):
   refuses uncommitted changes anywhere in the repo; refuses a runtime version (fingerprint) that no live build on
   that channel has: the list is `apps/mobile/release/live-fingerprints.json` (add a build's fingerprint when it
   ships, remove it when nobody runs it); writes `.env.local` for the branch (production: exactly like
   `build-upload.sh`, from the Keychain items `caltracker-supabase-staging-publishable-key` and
   `caltracker-posthog-staging-key`; staging: the staging project, `STAGING_SUPABASE_URL` and its publishable key in
   `plugins/release-env.js`, and no analytics; shell `EXPO_PUBLIC_*` values are dropped) and puts your own
   `.env.local` back afterwards; runs the release env check; bundles with `expo export` and checks the exported
   bundle itself before uploading it (`scripts/update-guards.js`): every Supabase URL in it must be the branch's
   own, a staging bundle must carry the staging key and no PostHog key, a production bundle must not carry the
   staging key. Only then does it upload that same bundle (`eas update --skip-bundler`, with
   `EAS_UPDATE_SKIP_ENVIRONMENT_CHECK=1` so eas-cli does not stop to ask for an `--environment`; passing one would
   make the export ignore `.env.local`).
   `update:production` also requires HEAD to be exactly `origin/main` and asks y/N (`--yes` skips the question).
   Do not run `env:staging` for updates: the script writes the env itself.
4. On a phone with a **staging** build of the same native code (`expo run:ios --configuration Release` on a device;
   a Debug build, simulator or device, loads JS from Metro and never receives an OTA update),
   open the app, close it fully, open it again: the second start runs the update. Check the fix.
5. Publish the same commit to production: `pnpm --filter mobile update:production "Fix the rest timer label"`
   (from `origin/main`). Never `eas update:republish` a staging update to production: its JS has the staging
   database baked in, and a republish skips the bundle check. (Gradual 20% rollouts are not in the script yet.)
6. TestFlight testers get it on their next cold start (or foreground after 6 h + the next cold start). Watch
   PostHog `app_opened` broken down by `ota_update_id`, and `ota_update_failed`.

## Staging drill (practise the whole loop on the staging database)
Run it before the first real production update, and after any change to the update scripts. Nothing here touches
production data or production phones until step 5.
Without Xcode on the Mac, steps 1-3 run in the cloud: the **iOS Simulator (staging)** workflow builds the staging
Release app, and `drill: crash-a` publishes a crashing update to `staging`, opens the app three times on each
simulator, uploads the evidence and fixes forward (`docs/runbooks/ios-sim-cloud.md`).
1. **Staging Release app on the simulator** (Release, so it runs OTA updates; Debug loads JS from Metro):
   ```bash
   cd apps/mobile
   pnpm --filter mobile env:staging          # staging project, no analytics
   npx expo prebuild --platform ios --clean  # no SOVAFIT_UPDATE_CHANNEL: Expo.plist asks for channel "staging"
   npx expo run:ios --configuration Release  # the Xcode guard refuses unless the env is the staging database
   ```
   The build's fingerprint (`npx expo-updates fingerprint:generate --platform ios`) must be in
   `release/live-fingerprints.json` under `staging`; it equals the production build's for the same commit. Sign in
   with a staging test account (the staging project has made-up data only).
2. **Publish to staging**: make a visible JS-only change on a branch, commit it, then
   `pnpm --filter mobile update:staging "Drill: visible label change"`. Close the app fully, open it, close, open:
   the second start shows the change. Supabase Dashboard → staging project → Logs shows the requests; production
   shows none from this app.
3. **Crash drill**: commit a change that throws while the JS loads, before the first screen draws (e.g.
   `throw new Error('drill')` at module scope of the root layout file, outside any component), `update:staging "Drill: crash on launch"`, cold-start twice. expo-updates must mark the update bad
   and go back to the previous good update. (A throw inside a screen instead shows the crash screen on every launch
   until fixed: it happens after the first screen drew, so nothing rolls back.) Then roll it back for everyone on staging:
   `npx -y eas-cli@27.11.0 update:rollback <group id> --platform ios --message "Drill: roll back"` (group id from
   `update:list --branch staging`) and revert the commit.
4. **Guards**: `git checkout` a commit with a native change (or edit `live-fingerprints.json` locally and commit on
   a throwaway branch) and confirm `update:staging` stops with "would reach nobody" before bundling.
5. **Promote**: merge the change, then `pnpm --filter mobile update:production "<what changed>"` from that commit
   on `origin/main`. It rebuilds the same JS with the production values and passes the production bundle check.
   **Do not** use `eas update:republish --branch staging --destination-branch production`: since staging has its own
   database, a staging update carries the staging URL and key baked into its JS (`EXPO_PUBLIC_*`), and republishing
   copies it unchanged (no bundle check runs), so production phones would sign in to the staging database.

## Rolling back
- Undo the latest update on a branch (republishes the one before it; with none before, phones go back to the
  build's own JS):
  ```bash
  npx -y eas-cli@27.11.0 update:list --branch production          # find the bad group id
  npx -y eas-cli@27.11.0 update:rollback <group id> --platform ios --message "Roll back: <why>"
  ```
- Go straight back to the JS built into the app, for one runtime version:
  ```bash
  npx -y eas-cli@27.11.0 update:roll-back-to-embedded --branch production --platform ios \
    --runtime-version <fingerprint> --message "Back to the build's own JS"
  ```
- Re-ship an older good update: `npx -y eas-cli@27.11.0 update:republish --group <good group id> --platform ios --message "…"`.
Phones pick up a rollback like any update: on the next cold start. A phone running a broken update falls back by
itself only when the crash comes before the first screen draws; otherwise it keeps showing the crash screen until the
rollback or fix is published, then needs two opens (the first downloads it, the next one runs it).

## Not set up (on purpose)
- Code signing of updates (optional in Expo; needs a key pair and a certificate in the app). Updates are fetched over
  HTTPS from Expo with the project id; add signing if we ever host updates ourselves.

## Android
The same script publishes to Android with `--platform android` (iOS stays the default, unchanged). One platform per
run; to ship a JS change to both phones, run it twice:
```bash
pnpm --filter mobile update:staging "Fix the rest timer label"                      # iPhone (default)
pnpm --filter mobile update:staging "Fix the rest timer label" --platform android   # Android
pnpm --filter mobile update:production "Fix the rest timer label" --platform android
```
- Android has its own fingerprints: the `android` section of `apps/mobile/release/live-fingerprints.json`, per
  channel (`production`, `staging`). It starts empty, so every Android publish is refused until a Play build's
  fingerprint is listed (staging has the local emulator Release build; production has none until a Play build ships). The Android Play build workflow prints the fingerprint in its run summary; add it when that
  bundle ships on Play, remove it when nobody runs it.
- `google-services.json` (Android push) is left out of the fingerprint (`fingerprint.config.js`): only the Play build
  has the file, so hashing it gave that build a runtime version no publish could match. Changing it needs a new build.
  Before the first production publish, check the workflow summary's fingerprint equals the one inside the `.aab`
  (`unzip -p app-release.aab base/assets/fingerprint`); it has not been compared on a CI build yet.
- The script bundles with `expo export --platform android`, checks `_expo/static/js/android` (same database checks
  as iOS) and uploads with `eas update --platform android`.
- Rolling back: the same commands as above with `--platform android`.
