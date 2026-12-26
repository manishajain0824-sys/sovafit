# iPhone app end-to-end tests (Maestro, iOS Simulator)

A small smoke suite drives the real Sovafit iPhone app in the iOS Simulator, the way a client uses it, against the
**local** Supabase stack on your Mac (never staging or production). It uses [Maestro](https://maestro.mobile.dev)
(free, open source).

```bash
pnpm db:start            # local Supabase, if it isn't running (the runner starts it otherwise)
pnpm import:exercises    # once per database reset: the flows use the built-in Barbell Squat
pnpm mobile:e2e          # build if needed, then run the suite once
pnpm mobile:e2e --repeat 3
```

## What it checks

Flows live in `apps/mobile/.maestro/smoke/` (order in `smoke/config.yaml`). Each starts from a fresh install and signs
in as the seed client `client@demo.local` ("Demo Rivera", password `demo-password-123`, from `supabase/seed.sql`).

| Flow | What it proves |
|---|---|
| `sign-in.yaml` | A wrong password shows "Wrong email or password." and keeps the form; the right one lands on Today. |
| `log-set.yaml` | Today's "E2E Log" opens, set 1 ticks, the local DB has 1 done set, and after closing and reopening the app Today says "1 of 3 sets" and Continue shows set 1 still ticked. |
| `rest-day-past.yaml` | On a rest day, "+ Add a workout" opens the Log a workout sheet, Do a past workout lists the seeded "E2E Past Squat", and tapping it starts that workout. |
| `offline-sync.yaml` | With the app cut off from the server, a ticked set stays on the phone ("Not synced yet") and the server has none; back online, reopening uploads it. |
| `sign-out.yaml` | Settings › Sign out asks first (Cancel keeps you in), then returns to sign-in, and a relaunch stays signed out. |

Test data comes from the existing service-role helpers in `apps/mobile/scripts/e2e-helper.ts` (local only: they
refuse any host but 127.0.0.1/localhost), called from the flows through `helpers/call.js`. New actions for this
suite: `seed-rest-day`, `log-sets`, `net-down` / `net-up`. Every flow removes its "E2E " workouts and the demo
client's logs at the end. Auth is plain email + password (no email link needed), so Mailpit isn't used.

## What `pnpm mobile:e2e` does (`apps/mobile/scripts/mobile-e2e.sh`)

1. Takes `/tmp/sovafit-heavy.lock` for the whole run (other heavy jobs wait), stops if `/` has under 8 GB free.
2. Checks Supabase is local (starts it under `/tmp/sovafit-localdb.lock` if it isn't running).
3. Builds a **simulator Debug** app once (`expo prebuild` + `pod install` + `xcodebuild`, no signing) into
   `apps/mobile/ios/build/` in this checkout, then deletes the build intermediates (only `Sovafit.app` is kept,
   a few hundred MB). The build needs roughly 6 GB while it runs: if free space falls under 8 GB it is stopped and
   `apps/mobile/ios` deleted. `--rebuild` builds again (needed after native changes: a new native module, `app.json` plugins).
4. Boots one simulator (`MOBILE_E2E_DEVICE`, default "iPhone 18 Pro"); stops if a different one is already booted.
   Installs the app.
5. Starts the helper bridge (port 54399) with a relay (port 54398) to local Supabase, and Metro on 8081 with
   `EXPO_NO_DOTENV=1`, so the app's only settings are the relay URL and the local publishable/anon key: no `.env`
   file is read, no analytics key. The Debug app loads its JS from this Metro, so JS changes need no rebuild.
6. Runs the flows under the lock of the stack they run on (they reset its seed client's workouts): `/tmp/sovafit-localdb.lock`
   for the default stack, `/tmp/sovafit-localdb-<API port>.lock` for any other. `--repeat N` times.
   JUnit reports, screenshots and Maestro logs go to `apps/mobile/.maestro/out/` (git-ignored).
7. Stops Metro and the bridge and shuts the simulator down (`MOBILE_E2E_KEEP_SIM=1` keeps it).

Offline test: the app talks to Supabase only through the relay, so `net-down` cuts just the app off (the shared
local stack keeps running for everything else).

Other options: `pnpm mobile:e2e smoke/sign-in.yaml` (one flow), `MOBILE_E2E_APP=/path/Sovafit.app` (use a ready
build), `pnpm mobile:e2e --clean` (delete `apps/mobile/ios/build` and the output; do this before removing a worktree).

## Needs

Xcode with an iOS Simulator runtime, CocoaPods, Java 17 (`brew install openjdk@17`) and Maestro 2.x. Maestro, if
missing: `curl -fsSL https://get.maestro.mobile.dev | bash` (installs to `~/.maestro`, no sudo). Ports 8081, 54398
and 54399 must be free (another Metro on 8081 would serve the app its JS, so the runner refuses).

## A second run beside another one

Only where the Mac's rules allow two simulators. The two runs must share nothing, so the second one sets all of:

- its own checkout (worktree): the Metro log, `.maestro/out` and `ios/build` live in the checkout;
- its own simulator: `MOBILE_E2E_DEVICE`, plus `MOBILE_E2E_OWN_SIM=1` (another booted simulator no longer stops it; a
  simulator that another run is using always does). The first run needs `MOBILE_E2E_OWN_SIM=1` too when the second
  one's simulator may already be on;
- its own local Supabase stack (the flows reset the seed client), which gives it its own lock (step 6). The helper
  takes the address, the keys and the mailbox from that stack only; a stack that names no mailbox cannot run the
  flows that read an email;
- its own ports: `E2E_METRO_PORT`, `E2E_HELPER_PORT`, `E2E_PROXY_PORT`. On another Metro port the runner installs its
  own copy of the app with the port written inside it (`ip.txt`), because the app's saved setting is wiped by every
  `clearState`. That copy asks its own Metro or nobody, never the Metro on 8081;
- its own heavy-work lock: `E2E_HEAVY_LOCK=<file>`. With the shared `/tmp/sovafit-heavy.lock` it would simply wait for
  the first run to end.

Locks wait on themselves: don't wrap `mobile-e2e.sh` in `lockf` on the file you gave as `E2E_HEAVY_LOCK` (the script
takes it itself; a wrapper that must hold it sets `SOVAFIT_HEAVY_LOCK_HELD=1`), and when `run-e2e.sh` already runs under its stack's database lock, say so with the lock's path:
`E2E_DB_LOCK_HELD=/tmp/sovafit-localdb.lock` (it prints the lock it takes). `run-e2e.sh` always works on the stack
`supabase status` shows in its checkout, and stops when more than one simulator is booted and `E2E_SIM_UDID` is unset.
Both runners start and check the helper the same way (`scripts/e2e-own.sh`): they stop when the helper port is taken,
and go on only when their own helper answers on it (`/whoami`), never another run's. `run-e2e.sh` also claims its
simulator like `mobile-e2e.sh` (one run per simulator), so it needs one booted simulator or `E2E_SIM_UDID`.

A run that sets none of these behaves as before.

## Test IDs

The suite uses existing `testID`s only: `email-input`, `password-input`, `today-greeting`, `tab-today`,
`today-settings`, `sign-out`, `pages-title`, `page-0`, `exercise-name-0`, `tick-<b>-<e>-<s>`, `today-progress-<id>`,
`close-section`, `sync-pill`, `today-rest`, `today-log-anyway`, `swap-sheet`, `swap-build-own`, `swap-past-<logId>`,
`swap-past-empty`. No app code was changed for it.

## In CI

`.github/workflows/mobile-e2e.yml`: manual only (Actions › Mobile e2e › Run workflow, optional repeat count): no nightly run
(macOS minutes cost 10x once the repo is private) and **not** on pull requests (a simulator build takes a long time). It runs on GitHub's free macOS runner (public repo),
starts its own Supabase stack in Docker (Colima) with the CI project id, seeds it, installs Maestro and runs
`pnpm mobile:e2e`. No secrets. On failure the Maestro output is uploaded for 7 days. GitHub's Apple-silicon macOS
runners may not allow the VM Colima needs; if the "Start Docker" step fails, the suite is local-only until that
changes.

## When a flow fails

- Look at `apps/mobile/.maestro/out/run-<n>/` (screenshot at the failing step) and `apps/mobile/.expo-e2e-metro.log`.
- "port 8081 is in use": another Metro is running (`lsof -nP -iTCP:8081`); stop it.
- "another simulator is booted": shut yours down by name (`xcrun simctl shutdown "<its name>"`), never `all`: another
  run may be using its own.
- "the simulator … is in use by another run": two runs named the same simulator; give one of them another. The message
  names the claim file and the process that holds it.
- Missing Barbell Squat: `pnpm import:exercises`.
- After native changes: `pnpm mobile:e2e --rebuild`.
