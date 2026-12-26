# iOS TestFlight build in the cloud

The iPhone app is built, uploaded to TestFlight and released to testers by the GitHub Actions workflow
**iOS TestFlight** (`.github/workflows/ios-testflight.yml`) on a GitHub-hosted Mac. The repo is public, so the macOS
minutes are free. It replaces the local-Mac scripts `~/sovafit-ops/testflight/build-upload.sh` and `release.mjs`
and runs the same steps.

## How to release a build

1. In a normal PR, bump `ios.buildNumber` in `apps/mobile/app.json` (one higher than the last TestFlight build) and
   merge it.
2. GitHub -> Actions -> **iOS TestFlight** -> **Run workflow** (branch `main`):
   - `build_number`: the number now in `app.json` (the run stops if they differ).
   - `what_to_test`: the text testers see in TestFlight.
3. The run uses the `production` Environment (main branch only). It has no required reviewer on purpose: the
   independent approver agent checks each release before the run is started.
4. Wait about 30-90 minutes. The run summary lists what was done. Testers in the **Client** group get the build once
   Beta App Review approves it.

Re-running a failed run is safe: every release step checks first and skips what is already done. If the upload itself
already succeeded, App Store Connect refuses a second upload of the same build number: run the release step locally
(`node scripts/testflight-release.mjs <build> "<text>"` with the env below) or bump the number.

## What the workflow does

1. Checks the inputs (from `main`, digits only, matches `app.json`) and that CI finished green on a push of this
   exact commit (it stops if CI is missing, still running or failed), then checks out the commit.
2. Selects Xcode 27.2 (build 27B52) on the `xcode-27` runner image and fails if it
   differs. Node from `.nvmrc`, `pnpm install --frozen-lockfile`.
3. **Preflight (dry run, read only):** `scripts/testflight-release.mjs --dry-run` proves the App Store Connect key and
   the Supabase token work before the hour-long build.
4. The App Store Connect key is on disk only inside the steps that use it (preflight, export/upload, release):
   `scripts/ci-asc-key.sh` writes it to `$RUNNER_TEMP/asc/AuthKey.p8` (mode 600) and deletes it when the step ends.
   `pnpm install`, prebuild, `pod install` and the Xcode build never have it, so a compromised npm package, pod or
   build script cannot read it.
5. Writes `apps/mobile/.env.local`: production Supabase URL, `PROD_SUPABASE_PUBLISHABLE_KEY`, `PROD_POSTHOG_KEY`,
   PostHog host (same four lines as the local script).
6. `SOVAFIT_UPDATE_CHANNEL=production npx expo prebuild --platform ios --clean --no-install`, then `pod install`.
7. Guards: `Expo.plist` channel is `production`; entitlements include HealthKit, push, `applinks:sovafit.app` and
   `webcredentials:sovafit.app` (saved passwords, from build 21);
   `Info.plist` build number equals the input. The Release build also runs `plugins/release-env.js` (production
   database, public key only).
8. `xcodebuild archive` unsigned, then ad-hoc `codesign` of each widget and the app with the prebuilt `ios/*/*.entitlements`
   (an unsigned archive has no entitlements and export does not add them: builds 15-19 had no push token), then
   `xcodebuild -exportArchive` with `apps/mobile/ios-export/ExportOptions-local.plist` (destination export, team
   2FLKGUL793, `-allowProvisioningUpdates` + the API key). The exported IPA is unzipped and the job fails unless
   `aps-environment=production`, HealthKit, `applinks:sovafit.app` and `webcredentials:sovafit.app` are in it (output in the step summary). Then
   `xcrun altool --upload-app` uploads that same IPA. Signing uses a cloud-managed distribution certificate (needs the
   key's **Admin** role).
9. **Release** (`scripts/testflight-release.mjs`): waits for processing (up to 60 min), sets export compliance
   (no non-exempt encryption), sets What to Test, adds the build to the external group **Client**, submits Beta App
   Review, raises `app_config.ios_latest_build` (never `ios_min_build`; see environments.md for the minimum build).
10. Always: deletes the key file, `.env.local` and the build output.

Cache: only the CocoaPods download cache (pod sources). Xcode derived data is not cached, so no built app or JS
bundle is ever stored in the (repo-readable) Actions cache.

One build at a time (`concurrency: ios-testflight`, never cancels a running build). Note: if a third run is started
while one runs and another waits, GitHub cancels the waiting one.

## Secrets (production Environment)

| Secret | What | Status |
|---|---|---|
| `ASC_API_KEY_P8` | The App Store Connect API key file `AuthKey_<KEYID>.p8` from the new team (apple-team-move.md), **base64** | owner adds once |
| `ASC_API_KEY_ID` | The new team's key id (Admin role) | owner adds once |
| `ASC_ISSUER_ID` | The new team's issuer id | owner adds once |
| `TESTFLIGHT_BETA_GROUP_ID` | Id of the new team's external group "Client" | owner adds once |
| `PROD_SUPABASE_PUBLISHABLE_KEY` | Production publishable key (`sb_publishable_…`) | exists |
| `PROD_POSTHOG_KEY` | Production PostHog project key | exists |
| `APPLE_TEAM_ID_NEW` | `2FLKGUL793` (must match the export options; the build workflow reads this one) | owner adds (docs/runbooks/apple-team-move.md) |
| `PROD_SUPABASE_ACCESS_TOKEN` | Supabase Management API token (raises `ios_latest_build`) | exists |

### One-time owner step

On the owner's Mac, in Terminal (nothing is printed; the CLI reads the values from the pipe and from the prompt):

```sh
base64 -i ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8 | gh secret set ASC_API_KEY_P8 --env production --repo manishajain0824-sys/sovafit
gh secret set ASC_API_KEY_ID --env production --repo manishajain0824-sys/sovafit --body <KEYID>
gh secret set ASC_ISSUER_ID --env production --repo manishajain0824-sys/sovafit --body <ISSUER_ID>
```

Or GitHub -> repo Settings -> Environments -> `production` -> Environment secrets -> Add secret. Never add them as
repository secrets: only the `production` Environment (main branch only) may see them.

To rotate: create a new Admin key in App Store Connect (Users and Access -> Integrations -> App Store Connect API),
update the three secrets, revoke the old key.

## Public-repo safety

- No artifacts are uploaded (no `.ipa`, archive, logs or keys). Xcode logs stay on the runner; only result and error
  lines are printed.
- Secrets are given to the single step that needs them; `pnpm install` and the Xcode build never see the
  App Store Connect key ID, issuer or Supabase token. GitHub masks every secret value in the log.
- The key file is mode 600 under `$RUNNER_TEMP`, exists only during the preflight, export and release steps, and is
  deleted after each (plus an `always()` cleanup step; the runner is also thrown away). Its path is passed per step,
  never through `$GITHUB_ENV`.

## Running the release step locally

```sh
ASC_API_KEY_PATH=~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8 ASC_API_KEY_ID=<KEYID> \
ASC_ISSUER_ID=<ISSUER_ID> \
SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s sovafit-supabase-access-token -w)" \
node scripts/testflight-release.mjs 19 "What to test" --dry-run
```

Drop `--dry-run` to make the changes.
