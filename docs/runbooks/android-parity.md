# Android parity check (Phase 0)

What shipped on the iPhone app since PR #147, and what we expect on Android. **Nothing here has been run on an
Android device yet**: Phase 0 has no local Android tooling (the Mac has about 11 GB free), so statuses come from
reading the code, not from a phone. The first real check is the closed-test build
(`docs/runbooks/android-cloud-build.md`). Phase names are from `~/sovafit-ops/android/android-plan.md`.

Status: **Same** = shared JavaScript, expected to behave the same. **Fix** = known gap, a Phase A task owns it.
**Hide** = iPhone-only, hidden or replaced on Android. **Server** = no phone work.

| Feature (PR) | iPhone | Android (expected) | Owner |
| --- | --- | --- | --- |
| Logger v2: superset strip, make a superset, overview jump (#153, #154, #156) | Shipped | Same, but the number-pad bar above the keyboard is iOS-only (`keyboardWillChangeFrame`) | A6 Fix |
| Weight kg/lb and distance km/mi units (#157) | Shipped | Same (shared logic) | none |
| Theme switch reaches every element (#159), light refresh (#176, #178), dark refresh (#182) | Shipped | **Fix**: `dynamic-color.ts` returns the light colour on Android, so dark mode is a light/dark mix | A2 |
| Search in Log a workout (#163, #167) | Shipped | Same; keyboard must not cover results | A6 |
| Swap today's workout (#168, #169, #212), swapped shown as Swapped (#172) | Shipped | Same | none |
| Client metrics: customise, required metrics, coach bell (#170, #214), log a metric (#179, #184, #211) | Shipped | Same; the 10 `pageSheet` sheets open full screen and need back/inset checks | A4, A5, A9 |
| Sticker card: reveal, summary, Zoo book, saved image (#185, #196) | Shipped | Mostly same; `shadow*` props do not draw on Android, "Save image" needs a Photos check on Android 13-16 | A9 |
| Gym photos behind workout cards (#198, #203, #209) | Shipped | Same | none |
| Library icons and calculators (#201) | Shipped | Same | none |
| Edit own comment, comment threads (#204, #207) | Shipped | Same; the "..." menu sheet needs the Android back check | A5 |
| Notifications-off banner in the inbox (#205) | Shipped | **Fix**: push is APNs-only; banner wording says iPhone | Phase B, A7 |
| Error tracking for swallowed failures (#206, #228) | Shipped | Same; crash-report parser has only iOS stack fixtures | A9 |
| Client InBody scan form and tasks (#215) | Shipped | Same | none |
| Ask coach to hand a workout back (#216) | Shipped | Same | none |
| iPad keyboard fixes (#211, #230) | Shipped | n/a (tablet layout not in v1) | none |
| Disabled buttons readable (#231) | Shipped | Same | none |
| Web-only: coach Home v2, schedule, Training tab, fixtures, health check (#161, #165, #177, #183, #186, #192, #194, #200, #208, #210, #220) | Shipped | n/a | Server |
| Apple Health import | Shipped | **Hide** in v1; Health Connect is v1.1 | A8, Phase C |
| Lock-screen card (Live Activity) | Shipped | **Hide** in v1; ongoing notification is v1.1 | A8, Phase D |
| Update gate ("Update in TestFlight") | Shipped | **Fix**: Android versionCode must stay in lockstep with `ios.buildNumber` (set at build time) and the button text/URL is iOS-only | A3 |
| Invite links (`/invite/*`) | Universal links | **Fix**: no `assetlinks.json`, no intent filters yet (the `caltracker://` scheme works) | Phase E |
| OTA updates | Shipped | Channel is written into the Android manifest by the build script; `publish-update.sh` is iOS-only | Phase F |
| Sign-in autofill | Shipped | **Fix**: `sign-in.tsx` has no `autoComplete` on email/password | A9 |

Known build-level gaps in a Phase 0 bundle (fixed in Phase A, which changes the iOS fingerprint and so ships with
the next TestFlight build): `android:allowBackup` is still true (Expo's SecureStore backup rules are present), the
`SYSTEM_ALERT_WINDOW` permission is still in the manifest, and edge-to-edge insets are untested.
