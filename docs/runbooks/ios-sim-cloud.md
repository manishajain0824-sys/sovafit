# iPhone app on cloud iOS simulators (staging)

The owner's Mac has no Xcode, so simulator testing runs on GitHub's Macs: the workflow **iOS Simulator (staging)**
(`.github/workflows/ios-sim-staging.yml`). The repo is public, so the macOS minutes are free.

It builds the iPhone app for the simulator in **Release** (so it runs over-the-air updates like a phone), on update
channel **staging**, pointed at the **staging** Supabase project: the same build as the local OTA rehearsal
(`~/sovafit-ops/reviews/ota-staging-rehearsal.md`). Then it installs it on each simulator you name, runs a Maestro
flow and uploads the evidence.

## How to run it
GitHub -> Actions -> **iOS Simulator (staging)** -> **Run workflow**, or:
```bash
gh workflow run ios-sim-staging.yml --ref main \
  -f devices="iPhone SE (3rd generation),iPhone 17,iPad Air 11-inch (M3)" \
  -f flow=cloud/launch.yaml
gh run watch    # then: gh run download <run id>
```
- `devices`: 1-5 simulator names, comma-separated. Each gets its own Mac and runs in parallel. A name the runner
  doesn't have is created from the device type of that name on the newest iOS runtime; a wrong name fails and the
  log lists the names it has.
- `flow`: a flow file or folder under `apps/mobile/.maestro`:
  - `cloud/launch.yaml`: fresh install starts and shows sign-in (no account needed).
  - `cloud/sign-in.yaml`: signs in to staging and lands on Today. Needs the secrets below.
  - `cloud/ota-open-twice.yaml`: fresh install, three cold starts with a screenshot each (OTA evidence).
  - The smoke suite from PR #86 (`smoke/`) targets the local stack and its demo users, not staging; it needs a
    staging client account first.
- `drill`: `none`, or `crash-a` (below).
- From any branch once the workflow is on `main`; drills from `main` only. It can also be called from another
  workflow (`uses: ./.github/workflows/ios-sim-staging.yml`, `secrets: inherit`).

A run takes roughly 30-60 minutes (most of it the first build; later builds of the same native code reuse the
compiler cache).

## What you get (Artifacts on the run page, kept 7 days)
One `sim-<device>` artifact per device: `screen.mp4` (the whole run), `maestro/` and `screenshots/` (Maestro
screenshots and step logs), `report.xml`, `final.png`, `device.log` (the app's log: JS console and expo-updates),
`device-ota-lines.log` (just the update/crash lines), `expo-updates-*.txt` + the `.db` (which update ran and whether
it was marked good or failed), `crash-reports/`.
The repo is public, so artifacts are visible to any GitHub user: they show staging (made-up) data only, and the test
account's email and password are scrubbed from every text file (the email can still appear in a screenshot).

## Safety: never production
- The build uses the public staging URL and key from `plugins/release-env.js`; no production secret is read.
- Prebuild runs without `SOVAFIT_UPDATE_CHANNEL`, so the app asks for channel `staging`; the Xcode release guard
  refuses a staging build that bundles another database.
- The **Guard** step fails the job if the built app contains the production Supabase project ref anywhere, asks for
  any channel but `staging`, or its embedded JS fails the staging bundle check (`scripts/update-guards.js`). Each
  simulator job checks the downloaded app again.
- Publishing (drills only) uses `scripts/publish-update.sh staging`, with all its guards, from `main`, in the
  `staging` Environment.

## Caches
pnpm store (setup-node), CocoaPods downloads, and a ccache compiler cache keyed on the native fingerprint.
DerivedData is not cached: Xcode compares file times, and a fresh checkout changes them all, so a restored
DerivedData rebuilds everything anyway; ccache hashes the compiler inputs instead. None of these can change what
gets built (a stale entry is a miss).

## Secrets
| Secret | Where | Used for | Status |
|---|---|---|---|
| `STAGING_MOBILE_CLIENT_EMAIL`, `STAGING_MOBILE_CLIENT_PASSWORD` | repo | `cloud/sign-in.yaml` (a staging **client** account; coaches can't use the app) | not set yet |
| `EXPO_TOKEN` | `staging` Environment | drill publishing to EAS branch `staging` | not set yet |
Nothing else is needed: the staging URL and key are public and in the code.

## OTA crash drill A from the cloud
Drill A = an update whose **sign-in screen throws** while rendering (a crash after the first screen drew). The
rehearsal showed that this is not rolled back: the app closes on every launch until a fixed update is published.
1. Run with `drill: crash-a` from `main` (the flow is forced to `cloud/ota-open-twice.yaml`):
   ```bash
   gh workflow run ios-sim-staging.yml --ref main -f drill=crash-a -f devices="iPhone 17"
   ```
2. The run builds the staging app from `main`, then **drill-publish** commits a throw into `sign-in.tsx` locally
   (never pushed) and publishes it to branch `staging` (`publish-update.sh`; the fingerprint must equal the built
   app's and be listed for staging in `release/live-fingerprints.json`).
3. **simulate**: fresh install; start 1 runs the build's own JS and downloads the drill update; start 2 runs it
   (expected: crash, back to the home screen; `device-ota-lines.log` shows `[ota-drill] A`, `Unhandled JS Exception`
   and expo-updates `ErrorRecovery`); start 3 shows it crashes again (no rollback; the `.txt` DB dump shows the drill
   update with `successful_launch_count` > 0 and `failed_launch_count` 0).
4. **drill-restore** (always, once something was published): publishes the unmodified `main` commit to `staging`
   (fix forward), so staging ends healthy.
5. To prove recovery, run again with `drill: none`, `flow: cloud/ota-open-twice.yaml`: a fresh install gets the
   fixed update. (A phone stuck on the drill update needs two opens: one that downloads the fix during the crash's
   5 s recovery wait, one that runs it.)
6. Write the result up in `~/sovafit-ops/reviews/` with the run link and the artifacts.

Other channels are not possible from this workflow: the branch name is fixed to `staging` in the workflow and
`publish-update.sh` checks the bundle talks only to the staging database.
