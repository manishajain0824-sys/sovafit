# Client light-theme refresh: task plan

Spec: `docs/superpowers/specs/2026-12-03-client-light-theme-design.md`.

1. Gate: `lib/light-theme-flag.ts` (+ test), `LightThemeSync` in the signed-in layout (iOS only).
2. Theme core: `theme/light-refresh.ts` (palette, extras, store, lift, bigLabel) + test; `dynamicColor` third value
   (iOS + default); `use-theme.ts` (`refresh`, `colors`, `text`, `lift`, `bigLabel`); `typography.ts` (bigNumber sans
   when on); theme.ts one-offs (`photoCard`, `todayHeroScrim`, `segmentOnFill`, `moonColors`, hero date and buttons,
   `smallPrimary`, `inputFill`, `revealCoachText`).
3. Shared components: `<Card elevated|feature>`, `Button` (secondary white pill with outline, primary 19 pt label),
   `TextField` (white input), menu sheet groups, tab bar split.
4. Screens: move each hand-painted `palette.card` card onto `lift()` (Today, Workouts, You, Food, Community, logger,
   sheets, settings, metrics, swap sheet, forms, messages, history, coach); small primary buttons to `smallPrimary`;
   big primary buttons get `bigLabel()`; text uses of `brand` move off.
5. Guard test: no `primary` / `brand` / `meter` / `smallPrimary` as a text colour.
6. Typecheck, lint, mobile + shared + design-tokens tests, contrast guard (#155, run on a local merge).
7. Screenshots on a throwaway simulator (gate on Light + Dark, gate off Light Today).
8. One PR.
