import type { CSSProperties } from 'react';

/** Week circles per row: a short program fills the row, a long one wraps (12 per row at most, 6 on a phone). */
export function timelineColumns(weeks: number): { phone: number; wide: number } {
  const phone = weeks <= 6 ? weeks : weeks <= 8 ? 4 : 6;
  const wide = weeks <= 12 ? weeks : Math.ceil(weeks / Math.ceil(weeks / 12));
  return { phone, wide };
}

/** Circle size in px for a row of `cols`: bigger when there are few, never below the 12-week size (32) or above 48. */
export function timelineDot(cols: number, rowWidth: number): number {
  return Math.min(48, Math.max(32, Math.floor(rowWidth / cols) - 8));
}

/** The grid's custom properties (counts and sizes only; every colour stays a token in the CSS). */
export function timelineStyle(weeks: number): CSSProperties {
  const { phone, wide } = timelineColumns(weeks);
  return { '--wk-cols-phone': phone, '--wk-cols': wide, '--wk-dot-phone': `${timelineDot(phone, 340)}px`, '--wk-dot': `${timelineDot(wide, 380)}px` } as CSSProperties;
}
