// Logger v2's sizes (behind LOGGER_V2_ENABLED). Pure, so it is unit tested. Two changes from the current logger's:
// - a short phone (iPhone SE, 667 pt) is COMPACT: 44 pt boxes and ticks, 20 pt numbers and tighter gaps, so a
//   3-set exercise with Drop set / + Add set, the progress bar and Next all fit without scrolling (Fable review);
// - an iPad keeps ONE centred column, at most 560 pt wide, instead of a stretched phone or the two-column split.
import { tapTarget } from '@caltracker/design-tokens';
import type { LogLayout } from './log-layout';

/** Below this window height a phone is compact (iPhone SE and the like). */
export const COMPACT_HEIGHT = 700;
/** The widest the new logger's column gets (iPad). */
export const V2_MAX_WIDTH = 560;

export const isCompact = (width: number, height: number) => height < COMPACT_HEIGHT && width < 600;

/** The current logger's layout, adjusted for the new one (see above). */
export function loggerV2Layout(base: LogLayout, width: number, height: number): LogLayout {
  const maxWidth = Math.min(V2_MAX_WIDTH, base.maxWidth);
  const out: LogLayout = { ...base, split: false, maxWidth, column: Math.min(base.column, maxWidth), columnGap: 0 };
  if (!isCompact(width, height)) return out;
  return { ...out, box: tapTarget.min, number: 20, gutter: 12 };
}
