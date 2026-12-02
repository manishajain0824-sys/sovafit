/**
 * The on-colours: for every fill that does NOT follow the page (light in Light, dark in Dark), the colours that may
 * be drawn on it. Fills like copper, ivory pills, the selected ink chip or the dark photo card keep (or swap) their
 * lightness when the theme changes, so the theme's own text colour (ink, text2) can vanish on them in one theme.
 * pairs.test.ts checks every pair below in BOTH themes, and fails when a screen paints a non-following fill that is
 * missing here, so each new coloured background has to say what goes on it.
 *
 * Names are the ones screens use: `palette.X`, or theme.ts exports such as `photoCard.bg`, `segmentOnFill`.
 * min: 4.5 for text; 3 for icons and glyph marks (✓, •) that are not words.
 */
export const ON_COLOURS: ReadonlyArray<{ bg: string; on: readonly string[]; min: number; use: string }> = [
  { bg: 'palette.primary', on: ['palette.onPrimary'], min: 4.5, use: 'Copper primary buttons' },
  { bg: 'dinoTag', on: ['onDinoTag'], min: 4.5, use: 'DINO tag' },
  { bg: 'palette.brand', on: ['palette.onBrand'], min: 4.5, use: 'Copper chips, dots and the + Log button (copper in both themes)' },
  { bg: 'palette.brandDot', on: ['palette.onBrand'], min: 4.5, use: 'Ivory pill, ivory in both themes (logger overview hero)' },
  { bg: 'palette.onBrand', on: ['palette.brandDot', 'palette.brand'], min: 4.5, use: 'Near-black hero, dark in both themes' },
  { bg: 'palette.selected', on: ['palette.onSelected', 'white'], min: 4.5, use: 'Selected chip or day (ink in Light, ivory in Dark)' },
  { bg: 'palette.ink', on: ['palette.onSelected', 'white'], min: 4.5, use: 'Ink chips, toasts and undo bars (swap with the theme)' },
  { bg: 'palette.text', on: ['palette.onSelected', 'white'], min: 4.5, use: 'Same as ink' },
  { bg: 'palette.success', on: ['palette.onSuccess'], min: 4.5, use: 'Done circle and its ✓' },
  { bg: 'palette.error', on: ['palette.onError', 'white'], min: 4.5, use: 'Delete buttons' },
  { bg: 'palette.danger', on: ['palette.onError', 'white'], min: 4.5, use: 'Delete my account button' },
  ...(['exercise1', 'exercise2', 'exercise3', 'exercise4'] as const).map((e) => ({
    bg: `palette.${e}`,
    on: ['palette.onExercise'],
    min: 4.5,
    use: 'Number on a superset exercise dot',
  })),
  { bg: 'photoCard.bg', on: ['photoCard.text', 'photoCard.text2', 'photoCard.copperText'], min: 4.5, use: "Today's photo card, dark in both themes" },
  { bg: 'photoCard.primary', on: ['photoCard.onPrimary'], min: 4.5, use: "The photo card's copper button" },
  { bg: 'segmentOnFill', on: ['segmentOnText'], min: 4.5, use: 'Selected segment of a segmented control' },
  { bg: 'legendGold', on: ['onLegendGold'], min: 4.5, use: 'LEGEND tag' },
];

/** Non-following fills that never carry text or icons (bars, tracks, dots, dimmed backdrops, the QR quiet zone). */
export const GRAPHIC_FILLS: readonly string[] = ['palette.meter', 'palette.line', 'palette.text2', 'palette.qrLight', 'palette.logoMark', 'photoCard.track', 'photoCard.meter'];
