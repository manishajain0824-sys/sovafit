# Rebrand: CalTracker becomes Sovafit (Step Up logo, name and icons)

2026-11-28. Decisions by the product owner (final). Revised the same day: the first S letterform was rejected; the
owner chose the "Step Up" logo and removing CalTracker from everything people see, the client app's name included.

## Intent

Everything people see says **Sovafit** and shows the **Step Up** logo: the coach website, the admin site, the emails,
and the client iPhone app (its screens, home-screen name, icons, launch screen, permission prompts and lock-screen
card). The product moved to the sovafit.app domain (PRs #5 and #6); this brings the name and logo in line.

## Scope

- Coach website (`apps/web`) and admin site (`apps/admin`): page titles, sign-in and invite pages, help, legal pages,
  logo, favicon and home-screen icon.
- Shared strings (`packages/shared`): error messages and other copy used by more than one app.
- Server emails (`supabase/functions`), auth email templates (`supabase/templates`) and their subjects
  (`supabase/config.toml`), including the sender display name ("Sovafit <…@sovafit.app>", also in the workflows).
- Client app (`apps/mobile`): every screen, the home-screen name (`app.json` `name`), app icons (light, dark, tinted,
  Android), launch screen, iOS permission prompts, the Live Activity's name, Settings hints, share cards.
- One database message shown in the admin site ("A coach in this workspace is a … admin"), changed by a new migration
  that recreates that function (applied migrations are never edited).
- Tests that check visible text (unit, pgTAP, Playwright e2e, Maestro) change in step.

## Non-goals (stay as they are: invisible, or changing them would break things)

- Bundle id `app.caltracker.client` (changing it makes a new App Store app), the `caltracker://` URL scheme (old links
  and emails), the APNs topic, the Expo `slug` (only links the Expo project; no EAS project uses it).
- Internal names: `@caltracker/*` packages, storage keys (`caltracker.*`), cookies, database objects and settings,
  env var names, Cloudflare Worker names, repo file names, code comments, staff-only script output.
- The Supabase Auth SMTP sender name and the hosted project's auth templates are pushed by the owner via the API.

## Logo: "Step Up"

One bold forward-leaning peak with a single stair cut into its rising edge (progress, one step at a time), and the
drawn lowercase "sovafit" wordmark (no font needed). Source concept: `~/sovafit-ops/logo-concepts/round2/ascent/`
(`mark-3.svg`, `lockup-3.svg`, `icon-3.svg`).

- **Geometry lives in one place:** `packages/design-tokens/src/logo.ts` (mark path in a 100 box, wordmark strokes,
  lockup placement, tile cuts). The web, admin and mobile `Logo` components and `scripts/generate-logo.ts` read it.
- **Colours:** brown tile `#8E5030`, cream mark `#F3E9DE`, near-black wordmark (theme text). New colour token
  `logoMark`: copper on light, ivory on dark (the dark lockup is all ivory). Single-colour capable: `tone="mono"` (web,
  admin) / `color` (mobile) draws the whole logo in one colour, used on copper bands (admin sign-in, share cards).
- **Icon tile:** mark at 60 % of the tile (standard cut); at 32 px and below (favicons) the bigger small-size cut
  (76 %), as in the concept's build script. iOS dark icon: copper-tan mark on the system's dark backdrop; tinted: white
  mark for iOS to tint; Android: mark at 50 % inside the adaptive-icon safe zone.
- Generated: app icons, splash, in-app tile images, apple-icon, both favicons and the master SVGs
  (`packages/design-tokens/assets/logo-mark.svg`, `logo-lockup.svg`, `logo-lockup-dark.svg`).
- Mockup: `docs/design/rebrand/logo-mockup.png` (source `logo-mockup.svg`): lockups light/dark, icon sizes, iOS
  dark/tinted, home screen labelled "Sovafit", the logo in the apps.

## Notes

- Renaming `app.json` `name` renames the generated Xcode project (`ios/Sovafit.xcworkspace`, product `Sovafit.app`) on
  the next `expo prebuild --clean`; the bundle id is unchanged, so it stays the same App Store / TestFlight app.
- Reviewed replacements, file by file: only user-visible strings change.
