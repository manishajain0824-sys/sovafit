# Rebrand: CalTracker becomes Sovafit (logo, name and icons)

2026-11-28. Decisions by the product owner (final). Revised the same day: the first S letterform was rejected; the
owner chose the "Step Up" logo and removing CalTracker from everything people see, the client app's name included.
After an independent design review the owner picked the refined cut **R1** of Step Up (options in
`~/sovafit-ops/logo-concepts/refine/final-compare.png`). Later the same day the owner replaced Step Up with Luca's
Sova owl (see Logo below).

## Intent

Everything people see says **Sovafit** and shows the **Sova owl** logo: the coach website, the admin site, the emails,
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

## Logo: the Sova owl (replaces "Step Up" R1)

Later on 2026-11-28 the owner approved Luca's **Sova owl** in place of Step Up R1 (PR "feat: new Sova owl logo
everywhere"). One continuous copper stroke draws the S and the shield; two brows run from the ear tufts down to a V
beak; the letters O and A are the eyes, so the face reads S-O-V-A. Where strokes cross, the one underneath is cut by a
14-unit gap. Source and comparison pages: the round-4 folder in `~/sovafit-ops/logo-concepts/` (built by `src/build.py` from
`src/geometry.py`; `compare-short.png` is the owner's view). The drawn lowercase "sovafit" wordmark is unchanged.

- **Geometry lives in one place:** `packages/design-tokens/src/logo.ts`, in the round-4 1254-unit canvas: the full owl
  (`LOGO_MARK`: brows, S + shield centre line, swash, O ring, A, and the masks that make the over/under gaps), the
  tiny owl (`LOGO_TINY_MARK`, below 20 px: no letters or brows, heavier strokes, dot eyes, a small beak), the
  hand-pixelled 16 / 32 px favicons (`LOGO_FAVICON_PIXELS`), the wordmark and both lockups (`LOGO_LOCKUP.full` /
  `.small`: owl 90 units tall, optically centred on the word with its point 14 below the baseline, 22 units before
  the wordmark). The web, admin and mobile `Logo` components and `scripts/generate-logo.ts` read it.
- **Sizes (PO 2026-11-29, "use the iPhone app logo everywhere possible"):** the full S-O-V-A owl wherever the logo is
  drawn 20 px / pt tall or more (`LOGO_SMALL_BELOW`): web/admin header `md` (36 px), sign-in `lg` (~65 px), mobile `md`
  / `lg`, the collapsed coach sidebar (~32 px), the marketing nav and footer, the email logo; browser tabs use the app
  icon itself (SVG and 32 px). The tiny owl remains only where the letters turn to mush: the 16 px favicon
  (hand-pixelled), the Android notification icon and the 16–18 pt lock-screen card.
- **Colours:** token `logoMark` is deep copper `#8E5030` on light and brand copper `#B8734F` on dark (the dark lockup is
  a copper owl with the ivory wordmark). Single-colour capable: `tone="mono"` (web, admin) / `color` (mobile).
- **App icon:** the shiny copper owl on a near-black tile ("shiny-luca", matched to Luca's render; the pattern and bevel
  filter are in `generate-logo.ts`). iOS dark: the flat copper owl on the system backdrop; tinted: the white owl for iOS
  to tint (`app.json` `ios.icon` light/dark/tinted, supported by Expo SDK 58). Android adaptive: the shiny tile as the
  background (`#0E0B0C`), the shiny owl inside the 66 dp safe circle, a white monochrome layer; notification icon: the
  tiny owl, white (expo-notifications `icon`).
- **Generated:** app icons, splash (the rounded shiny icon), notification icon, the lock-screen tile (`logo-mark*.png`,
  tiny owl), the update screen's icon (`update-mark*.png`, the shiny icon, 112/224/336 px), apple-icon, favicons
  (`favicon.ico` 16+32, `icon1.png` 16, `icon2.png` 32, `icon.svg` tiny owl) for web and admin, and the master SVGs in
  `packages/design-tokens/assets/` (app icon, flat / light / mono / tiny marks, lockups light / dark, full / small).
- `docs/design/rebrand/logo-mockup.*` shows the superseded Step Up logo; the round-4 comparison pages replace it.

## Notes

- Renaming `app.json` `name` renames the generated Xcode project (`ios/Sovafit.xcworkspace`, product `Sovafit.app`) on
  the next `expo prebuild --clean`; the bundle id is unchanged, so it stays the same App Store / TestFlight app.
- Reviewed replacements, file by file: only user-visible strings change.
