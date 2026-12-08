# Android release bundle in the cloud

The Android app is built on a free GitHub Linux runner by the workflow **Android Play build**
(`.github/workflows/android-play.yml`). Manual only, no schedule. It makes a signed `.aab` for Google Play. It never
uses paid EAS Build, and nothing Android is built on the Mac (no SDK, Gradle or emulator there).

Package: `app.sovafit.client` (Play Console app created 7 Dec 2026). The iPhone bundle id stays `app.caltracker.client`.

## One-time setup (owner)

1. Make the upload keystore on the Mac (JDK 17 is installed). Pick two strong passwords, keep them in the Keychain:

   ```sh
   cd ~/sovafit-ops/android   # anywhere outside the repo
   keytool -genkeypair -v -keystore sovafit-upload.keystore -alias sovafit-upload \
     -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Sovafit, O=Sovafit, C=US"
   base64 -i sovafit-upload.keystore | pbcopy     # the secret value below
   ```

   Back the keystore file up (Keychain or password manager). Never commit it (`*.jks`/`*.keystore` are git-ignored).
   Play App Signing is on, so a lost upload key can be reset through Play support.
2. GitHub -> Settings -> Environments -> **production** -> add secrets:

   | Secret | Value |
   | --- | --- |
   | `ANDROID_UPLOAD_KEYSTORE_BASE64` | the base64 text from step 1 |
   | `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | keystore password |
   | `ANDROID_UPLOAD_KEY_ALIAS` | `sovafit-upload` |
   | `ANDROID_UPLOAD_KEY_PASSWORD` | key password (the same as the keystore password if keytool asked for only one) |

   `PROD_SUPABASE_PUBLISHABLE_KEY` and `PROD_POSTHOG_KEY` already exist for the iPhone build and are reused.

## Build and upload

1. Pick the version code: at least `ios.buildNumber` in `apps/mobile/app.json` (lockstep), and higher than every
   earlier Play upload. Nothing is committed: the workflow sets `android.package` (`app.sovafit.client`) and
   `android.versionCode` in its own checkout before prebuild, so the committed `app.json` and the iPhone fingerprint
   do not change (PR #254 is not needed for Android builds).
2. Actions -> **Android Play build** -> Run workflow (branch `main` only; it refuses any other branch and builds the
   commit it was started on): `version_code`, and `target` = `production` (real backend and channel) or `staging`.
3. About 15-25 minutes (first run; Gradle downloads are cached after). The run summary shows the upload-key
   certificate SHA-256. The `.aab` is attached to the run for 3 days (it holds only public values).
4. Play Console -> Testing -> **Closed testing** -> create release -> upload the `.aab`. The first upload fixes the
   upload key; the SHA-256 in the summary must match the one Play shows. Add the 12+ testers and keep them opted in
   for 14 days before applying for production access.

## What the workflow does

Checks it runs from `main`; sets package and versionCode in the CI copy of `app.json`; installs Node, JDK 17 and
Gradle (restore-only cache: the job holds the upload key, so it never writes the shared cache); writes `.env.local` (production or staging); `expo prebuild --platform android`; then
`apps/mobile/scripts/android-release-patch.js` (release signing from env vars instead of Expo's debug key, update
channel set in the manifest, versionCode check, no cleartext) and `plugins/release-env.js`; `gradlew bundleRelease` with
the keystore present only in that step; checks the bundle is not debug-signed; always deletes the keystore, env file and
`android/`. Nothing changes `app.json` plugins, so the iOS fingerprint is untouched.

All four ABIs are built (what Play wants). Not done yet: automatic upload with the Play Developer API (plan task G2,
needs the first manual upload and a service account), Firebase push (Phase B), App Links (Phase E).
