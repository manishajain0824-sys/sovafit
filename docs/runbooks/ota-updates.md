# Over-the-air updates (EAS Update)

From build 19 the iPhone app can get fixes without a new TestFlight build: we publish the new JavaScript and images to
Expo (EAS Update), and phones download them quietly. Builds are still made on this Mac
(`~/sovafit-ops/testflight/build-upload.sh`), not on EAS Build ("Using EAS Update without EAS Build" in Expo's docs).

## How it behaves on a phone
- Every cold start the app asks Expo for a newer update for its channel and runtime version, but never waits for the
  answer: it opens straight away with what it already has (`fallbackToCacheTimeout: 0`). A new update downloads in the
  background and is used from the **next** cold start. When the app comes back to the foreground it checks again, at
  most every 6 hours (`src/lib/ota-updates.ts`). No prompts, no reloads under the person.
- If a downloaded update crashes while the app is starting, expo-updates marks it bad and goes back to the JS built
  into the app (or the previous good update). It does not catch a crash later on, which is why updates go to staging
  first. PostHog's `app_opened` carries `ota_update_id` (`embedded` for the build's own JS), `ota_channel` and
  `ota_emergency` (true after such a rollback), so a problem can be traced to the update that shipped it.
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
- change `app.json` / `app.config.ts` outside `extra`.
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
2. `pnpm --filter mobile env:staging` (the update bundles `.env.local`, exactly like a build; the script refuses a
   local or non-https Supabase URL).
3. `pnpm --filter mobile update:staging "Fix the rest timer label"`. It prints the runtime version: it must match the
   build you test (Expo dashboard → the project → Updates / Fingerprints, or the build's
   `EXUpdates.bundle/fingerprint`).
4. On a phone with a **staging** build of the same native code (`expo run:ios --configuration Release` on a device),
   open the app, close it fully, open it again: the second start runs the update. Check the fix.
5. Promote that exact update to production (same files, no rebuild):
   ```bash
   npx -y eas-cli@27.11.0 update:republish --branch staging --destination-branch production --platform ios \
     --message "Promote: Fix the rest timer label"
   ```
   It asks which staging update group to copy; or pass `--group <group id>` from `eas update:list --branch staging`.
   Staging and production builds of the same code have the same fingerprint, so the copied update matches.
   Alternatively publish fresh with `pnpm --filter mobile update:production "…"`. For a gradual release add
   `--rollout-percentage 20` and raise it later (`eas update:edit`).
6. TestFlight testers get it on their next cold start (or foreground after 6 h + the next cold start). Watch
   PostHog `app_opened` by `ota_update_id`, and `ota_emergency`.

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
Phones pick up a rollback like any update: on the next cold start. A phone running a broken update that crashes on
launch already falls back to the embedded JS by itself.

## Not set up (on purpose)
- Code signing of updates (optional in Expo; needs a key pair and a certificate in the app). Updates are fetched over
  HTTPS from Expo with the project id; add signing if we ever host updates ourselves.
- Android: no Android builds yet; the scripts publish iOS only.
