# Client app light-theme refresh (design note)

Approved mockup: `sovafit-ops/mockups/light-theme-refresh/index.html` (head coach, 3 Dec 2026). That page is the spec;
this note says how it reaches the code.

## Scope
- Client app on iOS (apps/mobile), Light mode, every screen and tab.
- NOT the coach website or admin (they read `@caltracker/design-tokens`; those values do not change here; the coach site
  gets its own mockup later).
- Dark mode stays exactly as today. Android stays as today (it draws the light theme from plain strings that cannot be
  swapped at run time; the gate is iOS only, iPhone and iPad).
- "Done" stays green (decision on the mockup's open question).

## Gate
`apps/mobile/src/lib/light-theme-flag.ts`, same pattern as `client-metrics-flag.ts`: internal accounts
(`useInternalAccount`: `analytics_internal()`, SHA-256 email hashes, phone cache) plus `LIGHT_THEME_EVERYONE`.
Rolled out to every iOS client on 3 Dec 2026 (`LIGHT_THEME_EVERYONE = true`): the module switches the colours on while
the root layout loads, before the first frame, with no internal-account check and no redraw or remount.
Gate OFF: the app is unchanged (same colour values, no borders, no shadows, same type). Gate ON + Light: the new look.
Gate ON + Dark: unchanged.

## How it works
1. **Colours.** `theme/light-refresh.ts` holds the client-only light palette (`REFRESH_LIGHT`, every `ColorToken`) and
   the few new values (elevated card, feature card, track, outline, date on the photo). `dynamicColor(light, dark,
   refreshLight?)` records a third value; `setLightRefresh(on)` rewrites the light half of every recorded colour in
   place (the same mechanism as the Appearance pin, which already ships) and bumps the signed-in navigator's key so
   drawn screens redraw. `useTheme().colors` returns `REFRESH_LIGHT` when the refresh is on and the scheme is light.
   With the gate off nothing is rewritten, so every StyleSheet keeps today's values.
2. **Structure (non-colour).** Borders, shadows, sizes and font changes cannot ride on a colour, so they come from
   `useTheme()`: `refresh` (gate on AND light), `lift(kind)` (null when off) and `text(role)` (bigNumber moves to
   Bricolage 800 when on). `<Card>` takes `elevated` / `feature`; screens that painted `palette.card` by hand add
   `lift()` to the same view.
3. **Orange.** `primary` / `brand` / `meter` become bright orange `#D96828` (fills, progress, icons, selected tab icon
   only). All orange text uses `copperText` (`#A84920`). White on bright orange is only for 19 pt bold labels
   (`bigLabel()`), so small buttons that used `primary` move to `smallPrimary` (gate off: same value as primary;
   on: burnt). A test blocks `primary`, `brand`, `meter` (and `smallPrimary`) as a text `color`.
4. **Tab bar.** On: card colour with a hairline and a faint upward shadow; orange icon, burnt label.
5. **One-offs in theme.ts.** `photoCard` (feature `#191A19`, bright orange button with white 19 pt label, light-orange
   label), `todayHeroScrim` (fades to the new page colour), `segmentOnFill` (white), moon colours, hero date `#5C524A`,
   header buttons white with border.
6. **Type.** Screen titles 30, greeting 34 (was 44), Today workout title 28, data in Bricolage 800.

## Contrast (Light, refresh)
From the mockup's table: text 17.5/14.7, text2 5.5/4.6, burnt 5.6/4.7, white on burnt 5.8, white on orange 3.5 (19 pt
bold only), cream on charcoal 17.1, light orange on charcoal 7.0. `light-refresh.test.ts` checks these pairs.

## Ships
JS only (tokens, styles, one bundled font already in the app): over the air, no build.

## Notes for reviewers
- Contrast guard (#155, not merged yet): it reads theme.ts with today's light/dark halves, so the refresh values are
  checked by `light-refresh.test.ts` instead. Two existing allowlist entries (the day-strip ● pips) are now keyed
  `palette.brand on elevatedFill` (same colours as before when the gate is off); #155 needs those two keys when it lands.
- Screens drawn before the internal answer arrives redraw once when it does (same as logger v2's switch).
- Android keeps today's light theme (plain-string colours); the gate is iOS only (iPhone and iPad).
- A gate change never redraws the screens while a workout is stored on the phone (the redraw would drop what is being
  typed in the logger); it applies once the workout is gone.
- After an internal account signs out, the sign-in screen keeps the refreshed look until the app restarts.
- Logged follow-ups: the tab badge colour on non-gated screens; a scroll check on older/smaller iPhones.
