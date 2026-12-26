/**
 * Two buttons side by side: the main one takes the room left, the second is as wide as its words. When the words don't
 * fit on one line (a small phone at the largest text) the second goes under the first and both take the full width,
 * instead of the main button being squeezed into a tall column. Styles only, no measuring: the row wraps, and the
 * second button's share of the spare room on one line is too small to see (under 0.01 pt).
 */
export const buttonPair = {
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  /** flexBasis auto: the row wraps on the words' real width. `flex: 1` (basis 0) never wrapped, it squeezed. */
  main: { flexGrow: 100000, flexShrink: 1, flexBasis: 'auto' },
  second: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
} as const;
