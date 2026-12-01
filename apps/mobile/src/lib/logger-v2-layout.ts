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

/** The exercise strip's sizes: the current exercise's card, its photo and name, and the neighbour tabs beside it. */
export type StripSizes = { card: number; thumb: number; name: number; nameLine: number; tab: number; tabWidth: number };

/**
 * A taller, more prominent current-exercise card (Luis, mock-up screen a: "make the current exercise card bigger, use
 * the empty space at the bottom"). It grows into the spare room under the Sets card, measured on device in the round-3
 * review: about 31 pt on iPhone SE and 44 pt on iPhone 17 with a 3-set exercise and Drop set / Add set. So the SE card
 * grows by 16 pt (15 pt still spare, nothing scrolls) and a regular phone's by 24; an iPad, with room to spare, more.
 * The tabs keep about the same share of the card's height, the name grows by one or two points (moderate type).
 */
export function stripSizes(width: number, height: number): StripSizes {
  if (isCompact(width, height)) return { card: 80, thumb: 48, name: 18, nameLine: 22, tab: 66, tabWidth: 72 };
  if (width >= 600) return { card: 112, thumb: 68, name: 21, nameLine: 26, tab: 92, tabWidth: 84 };
  return { card: 100, thumb: 60, name: 19, nameLine: 23, tab: 82, tabWidth: 72 };
}
