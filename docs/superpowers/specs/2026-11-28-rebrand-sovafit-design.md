# Rebrand: CalTracker becomes Sovafit (Step Up logo, name and icons)

2026-11-28. Decisions by the product owner (final). Revised the same day: the first S letterform was rejected; the
owner chose the "Step Up" logo and removing CalTracker from everything people see, the client app's name included.
After an independent design review the owner picked the refined cut **R1** of Step Up (options in
`~/sovafit-ops/logo-concepts/refine/final-compare.png`).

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
  (`20261128000300_admin_blocker_sovafit.sql`, numbered after PR #8's `…0200`) that recreates that function (applied
  migrations are never edited).
- Tests that check visible text (unit, pgTAP, Playwright e2e, Maestro) change in step.

## Non-goals (stay as they are: invisible, or changing them would break things)

- Bundle id `app.caltracker.client` (changing it makes a new App Store app), the `caltracker://` URL scheme (old links
  and emails), the APNs topic, the Expo `slug` (only links the Expo project; no EAS project uses it).
- Internal names: `@caltracker/*` packages, storage keys (`caltracker.*`), cookies, database objects and settings,
  env var names, Cloudflare Worker names, repo file names, code comments, staff-only script output.
- The Supabase Auth SMTP sender name and the hosted project's auth templates are pushed by the owner via the API.

## Logo: "Step Up", refined cut R1

A forward-leaning peak rising from a single stair (progress, one step at a time), and the drawn lowercase "sovafit"
wordmark (no font needed). Source concept: `~/sovafit-ops/logo-concepts/round2/ascent/` (mark-3, lockup-3); refined
after review in `~/sovafit-ops/logo-concepts/refine/` (row R1 of `final-compare.png`).

- **R1 over the first concept:** the leg is an even 14 units wide (it tapered to about 6 at the step); the riser is
  vertical, so it reads as a step rather than a ramp; the mark fills 66 % of the tile (was 60 %) and is optically
  centred (box-centred, then 1 left and 1.5 up); in the lockup the mark's foot sits on the wordmark's baseline; the
  wordmark has 1.5 units more air before "i" and "t". Path: `M14 88 L14 70 L38 70 L58 12 L97 60 L69 60 L60.05 48.99
  L46.6 88Z` (100-unit box).
- **Geometry lives in one place:** `packages/design-tokens/src/logo.ts` (mark path and corners, wordmark strokes,
  lockup placement, tile cuts). The web, admin and mobile `Logo` components and `scripts/generate-logo.ts` read it.
- **Colours:** brown tile `#8E5030`, cream mark `#F3E9DE` (5.25 : 1), near-black wordmark (theme text). Colour token
  `logoMark`: copper on light, ivory on dark (the dark lockup is all ivory). Single-colour capable: `tone="mono"` (web,
  admin) / `color` (mobile) draws the whole logo in one colour, used on copper bands (admin sign-in, share cards).
- **Cuts:** standard tile `translate(12.37 15.5) scale(0.66)`; small-size cut for 32 px and below
  `translate(4.6 8.5) scale(0.8)` (favicons and the lock-screen card's tile, drawn at 16 pt). Android adaptive
  foreground: box-centred at scale 0.526, the largest that keeps every corner within 32 dp of the centre (1 dp inside
  the 66 dp safe circle). iOS dark icon: copper-tan mark on the system's dark backdrop; tinted: white mark for iOS to
  tint.
- **Generated:** app icons (light, dark, tinted, Android foreground/background/monochrome), splash, the lock-screen
  tile (`logo-mark*.png`, small cut), the update screen's untiled mark (`update-mark*.png`, 112/224/336 px), apple-icon,
  both favicons and the master SVGs (`packages/design-tokens/assets/logo-mark.svg`, `logo-lockup.svg`,
  `logo-lockup-dark.svg`).
- Mockup: `docs/design/rebrand/logo-mockup.png` (source `logo-mockup.svg`): lockups light/dark, icon sizes, iOS
  dark/tinted, home screen labelled "Sovafit", the logo in the apps.

## Notes

- Renaming `app.json` `name` renames the generated Xcode project (`ios/Sovafit.xcworkspace`, product `Sovafit.app`) on
  the next `expo prebuild --clean`; the bundle id is unchanged, so it stays the same App Store / TestFlight app.
- Reviewed replacements, file by file: only user-visible strings change.
