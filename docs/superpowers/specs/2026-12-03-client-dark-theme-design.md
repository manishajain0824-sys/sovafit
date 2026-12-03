# Client app dark-theme refresh (design note)

Approved mockup: `sovafit-ops/mockups/coach-dark-theme/index.html`, client-app section (head coach, 3 Dec 2026). That
page is the spec; this note says how it reaches the code. Sister of the light refresh
(`2026-12-03-client-light-theme-design.md`), built the same way.

## Scope
- Client app on iOS (apps/mobile), Dark mode, every screen, tab, sheet and the logger.
- NOT the coach website (it reads `@caltracker/design-tokens`; those values do not change here).
- Light mode does not change at all (already refreshed for everyone). Android stays as today.
- Layouts unchanged. Kept: Done green, warning/error/info colours, exercise colours, body map, my chat bubble #4A3528.

## Gate
`apps/mobile/src/lib/dark-theme-flag.ts`, a copy of `light-theme-flag.ts`: internal accounts (`useInternalAccount`) plus
`DARK_THEME_EVERYONE` (false for now). iOS only. `DarkThemeSync` in the signed-in layout applies a change (rewrite the
dark halves in place + redraw), never while a workout is stored on the phone (the logger safety rule). With
`DARK_THEME_EVERYONE = true` the colours switch while the root layout loads, before the first frame.
Gate OFF: Dark is exactly today's. Gate ON + Light: unchanged.

## How it works
1. **Colours.** `theme/dark-refresh.ts` holds `REFRESH_DARK` (every token) and `REFRESH_EXTRA_DARK` (elevated #292522,
   tab bar #0D0D0C, copper tint #3A2A20 + #B8734F hairline, pill #332E2A, input #171615, deep copper #8E5030…).
   `dynamicColor(light, dark, refreshLight?, refreshDark?)` records a fourth value; `setDarkRefresh(on)` rewrites only
   the dark halves. `useTheme().colors` is `REFRESH_DARK` when the gate is on and the scheme is dark.
2. **Structure.** `useTheme()` adds `darkRefresh` (gate on AND dark) and `restyled` (`refresh || darkRefresh`) for what
   both refreshes share: lifted cards (`lift()` returns the dark border + soft black shadow), secondary pills, moderate
   titles (greeting 34, workout title 28, sheet titles 24), numbers in Bricolage 800. Light-only details stay on
   `refresh`: You tiles split, 19 pt labels, the burnt "+ Add meal", the warm Apple Health row.
3. **Selected state.** The `selected` token stays ivory (body-map numbers, reaction name). Chips, filters, day tiles,
   segments and the logger's current set/exercise use new colours (`chipOnFill/Edge/Text`, `inkChipFill/Edge`,
   `segmentOnEdge`, `currentEdge`) whose light halves equal today's values exactly; in the dark refresh they are the
   copper tint with a copper hairline and a light label.
4. **Buttons.** Primary = button copper #9A5835 with a light #F3E9DE label (4.6 : 1 at any size), pressed deep copper
   #8E5030, disabled the chip charcoal with a muted label (Button, chat Send).
5. **Feature cards.** Today's workout card and the Food total: elevated #292522 + copper hairline (rgba 184,115,79,.45);
   the plate fade targets the elevated colour, the mountain photo is dimmed to 60% and fades into #121211.
6. **You.** Tiles stay one joined card (hairline, #39332E dividers); "This week" is a plain card with elevated insets;
   Strength splits lift name / weight as in the mockup.
7. **Orange guard.** `no-orange-text.test.ts` now also blocks the dark refresh's copper fills and edges as text;
   `dark-refresh.test.ts` checks the mockup's contrast table.

## Ships
JS only: over the air, no build.

## Notes for reviewers
- Unselected chips keep today's outlines; secondary pills use #332E2A everywhere (the mockup uses #292522 on the page
  and #332E2A on elevated cards; one value keeps it simple).
- Screens drawn before the internal answer arrives redraw once when it does (as the light refresh did internally).

## Design review fixes (3 Dec, Fable review of #182)

- Logger overview: the stage is the elevated charcoal with a copper hairline under it; "Back to your sets" is button copper; the bar is the copper mark on a track.
- Sheet chips (metrics, flags): unselected chips get the 1 px #4A423B edge; every chip, segment and the current set use a 1 px edge (`useTheme().hairline()`).
- Drop set / Add set and History / Notes are the standard secondary pill (charcoal, 1 px #4A423B); History / Notes lose the capsule round them.
- Today: Swapped and extra-workout cards are standard cards (only the hero is elevated); the Swap pill has a 1 px #7A6E63 edge.
- Text caret and selection are copper (`useTheme().caret`); Connect Apple Health gets the #39332E card edge.
- All gated on the dark refresh: Light and gate-off Dark are unchanged.
- Left as they are: greeting/title sizes (shared with the light refresh) and the sign-in screen's blue "Let's train!" (already there before this PR).
