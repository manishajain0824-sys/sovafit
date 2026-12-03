# Client dark-theme refresh: task plan

Spec: `docs/superpowers/specs/2026-12-03-client-dark-theme-design.md`.

1. Gate: `lib/dark-theme-flag.ts` (+ test), import in the root layout, `DarkThemeSync` in the signed-in layout.
2. Theme core: `theme/dark-refresh.ts` (palette, extras, lift, store) + test; `dynamicColor` fourth value (iOS +
   default) + test; `use-theme.ts` (`darkRefresh`, `restyled`, dark `lift`, `colors`); theme.ts extras get dark values
   (elevated, sheet, input, pill, tile, feature, smallPrimary, switch, segment, photo card, hero scrim, tab bar, chip
   selection colours).
3. Shared components: Button (pressed/disabled), Hero, round nav buttons, sheet titles, tab bar.
4. Screens: Today (header, photo card, pills), Workouts (day tiles, pills), You (joined grid, insets), Food (day strip,
   total), Community (filters), logger (current set/exercise edge, pills), sheets (chips), Profile (units, switch),
   Metrics (+ Log, segments), chat (disabled Send), notifications switch, strength/coach-meals/feel/picker chips.
5. Orange guard extended to the dark refresh's copper fills and edges.
6. Typecheck, lint, mobile + shared + design-tokens tests.
7. Screenshots on a throwaway simulator: gate ON Dark (every main screen), gate OFF Dark and Light pixel-diffed against
   origin/main.
8. One PR.
