/**
 * Reviewed exceptions to the Light/Dark contrast scan (scan.test.ts). Key: `path from src: fg on bg`, exactly as the
 * failing test prints it. Add one only when the pair can't actually meet on screen (say, two conditional styles that
 * never apply together) and say why. Entries that no longer match fail the test, so the list stays honest; `pending`
 * entries are real bugs being fixed on another branch and may disappear without failing.
 */
export const CONTRAST_ALLOWLIST: ReadonlyArray<{ key: string; reason: string; pending?: true }> = [
  {
    key: 'components/log/section-start.tsx: palette.ink on palette.brandDot',
    reason: 'The logger overview\'s "Back to your sets" pill: a real bug, being fixed on feat/logger-skip-superset (label becomes palette.onBrand).',
    pending: true,
  },
  {
    key: 'app/(app)/(tabs)/workouts.tsx: palette.brand on palette.card',
    reason: 'The day strip\'s copper pip is a dot glyph (a mark, not words): 3.5 : 1 light, 4.0 : 1 dark, above the 3 : 1 for graphics.',
  },
  {
    key: 'components/food/day-strip.tsx: palette.brand on palette.card',
    reason: 'The food day strip\'s copper ● is a dot glyph (a mark, not words): 3.5 : 1 light, 4.0 : 1 dark, above the 3 : 1 for graphics.',
  },
  {
    key: 'app/(app)/delete-account.tsx: palette.dangerDeep on palette.danger',
    reason: 'The spinner shows only while busy, and `ready` is false while busy, so it always sits on the pale unready button, never the red one.',
  },
  {
    key: 'components/log/superset-table.tsx: palette.text on palette.success',
    reason: 'The "2/3" count shows only when `partial`, which is `!line.done && …`, so it never sits on the green done circle.',
  },
];
