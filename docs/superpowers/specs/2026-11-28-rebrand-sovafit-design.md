# Rebrand: CalTracker becomes Sovafit (logo + visible text)

2026-11-28. Decisions by the product owner (final).

## Intent

Everything people see in the coach website, the admin site, the emails and the client app's screens says **Sovafit** instead of CalTracker, and the logo's "C" becomes an "S". The product moved to the sovafit.app domain (PRs #5 and #6); this brings the name and logo in line.

## Scope

- Coach website (`apps/web`) and admin site (`apps/admin`): page titles, sign-in and invite pages, help, legal pages, logo and wordmark, favicon and home-screen icon.
- Shared strings (`packages/shared`): notification text, labels, copy used by more than one app.
- Server emails (`supabase/functions`) and auth email templates (`supabase/templates`, subjects in `supabase/config.toml`), including the sender display name ("Sovafit <…@sovafit.app>", also in the deploy workflow).
- Client iPhone app screens (`apps/mobile`): in-app text, the sign-in logo and wordmark, help/about text, share cards, push and Live Activity text.
- Tests that check visible text (unit tests, Playwright e2e, Maestro flows) change in step.

## Non-goals (deliberately stays CalTracker for now)

- The client app's own name: `apps/mobile/app.json` `expo.name` "CalTracker", the home-screen name, the TestFlight / App Store name.
- The client app's home-screen icon and launch screen (`icon.png`, `icon-dark.png`, `icon-tinted.png`, Android icons, `splash-icon.png`): they keep the C, to match the name under the icon.
- iOS permission prompts in `app.json` (iOS shows them as "“CalTracker” would like to…", so their text keeps naming CalTracker).
- Bundle id `app.caltracker.client`, URL scheme `caltracker://`, APNs topic.
- Internal names nobody sees: `@caltracker/*` packages, cookie names, storage keys (`caltracker.*`), database objects, env var names, Cloudflare Worker names, file names, code comments.
- Applied migrations (`supabase/migrations`) are history and are not edited; any user-visible text they generate is reported instead.
- The Supabase Auth SMTP sender name (dashboard setting; the PO changes it).

## Approach

1. **Logo.** Same 120 × 120 tile, radius 27, copper `#8E5030` with ivory `#F3E9DE` (in-app: brand tile, ink letter, ivory dot from the tokens), same 16-unit round-capped stroke and the same finishing dot. The C ring is replaced by a geometric S built from two stacked elliptical arcs (rx 24, ry 17), the stroke ending bottom-left with the dot finishing it, the way the C's dot finishes the ring. Path: `M81.8 35.8 A24 17 0 1 0 60 60 A24 17 0 1 1 53.8 93.4`, dot at (38, 76) r 9. Wordmark: lowercase `sovafit` in Bricolage Grotesque 800, as before.
   - Mockup: `docs/design/rebrand/logo-mockup.png` (source `logo-mockup.svg`), old and new side by side.
   - `scripts/generate-logo.ts` gets a letter option: web/admin icons and the in-app logo images use the S; the client app's own icon and splash outputs stay on the C.
2. **Text.** Reviewed replacements, file by file: only user-visible strings change. Identifiers, keys and comments stay.
3. **Tests.** Update assertions on visible text in the same change; run typecheck, lint and all workspace tests.
