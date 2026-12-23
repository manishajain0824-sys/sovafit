// Logger v2's sizes (who sees it: lib/logger-v2-flag.ts). Pure, so it is unit tested. Two changes from the current logger's:
// - a short phone (iPhone SE, 667 pt) is COMPACT: 44 pt boxes and ticks, 20 pt numbers and tighter gaps, so a
//   3-set exercise with Drop set / + Add set, the progress bar and Next all fit without scrolling (Fable review);
// - an iPad keeps ONE centred column, at most 560 pt wide, instead of a stretched phone or the two-column split.
import { tapTarget } from '@caltracker/design-tokens';
import { isLargeText } from './large-text';
import type { LogLayout } from './log-layout';

/** Below this window height a phone is compact (iPhone SE and the like). */
export const COMPACT_HEIGHT = 700;
/** A regular phone's boxes and ticks: a little under the logger's 54 pt, for a more compact Sets card (coach, 8 Dec). */
export const PHONE_BOX = 50;
/** The widest the new logger's column gets (iPad). */
export const V2_MAX_WIDTH = 560;

export const isCompact = (width: number, height: number) => height < COMPACT_HEIGHT && width < 600;

/** The current logger's layout, adjusted for the new one (see above). */
export function loggerV2Layout(base: LogLayout, width: number, height: number): LogLayout {
  const maxWidth = Math.min(V2_MAX_WIDTH, base.maxWidth);
  const out: LogLayout = { ...base, split: false, maxWidth, column: Math.min(base.column, maxWidth), columnGap: 0 };
  if (!isCompact(width, height)) return width < 600 ? { ...out, box: Math.min(out.box, PHONE_BOX) } : out;
  return { ...out, box: tapTarget.min, number: 20, gutter: 12 };
}

/** The exercise strip's sizes: the current exercise's card, its photo and name, and the neighbour tabs beside it. */
export type StripSizes = {
  card: number;
  thumb: number;
  thumbRadius: number;
  name: number;
  nameLine: number;
  nameLines: number;
  /** Inside the card: its side padding and the gap between photo and name. */
  pad: number;
  tab: number;
  tabWidth: number;
  /** Between the tabs and the card. */
  gap: number;
};

/** iPhone 17-class phones: the approved mock-up (Luis's direction, screen a, republished 1 Dec 2026). */
const PHONE: StripSizes = { card: 112, thumb: 74, thumbRadius: 14, name: 18, nameLine: 22, nameLines: 3, pad: 12, tab: 86, tabWidth: 72, gap: 9 };
/** iPhone SE: the mock-up's SE sizes, which leave 8 pt to spare under a 3-set exercise with Drop set / Add set. */
const SE: StripSizes = { card: 84, thumb: 60, thumbRadius: 12, name: 16.5, nameLine: 20, nameLines: 2, pad: 11, tab: 68, tabWidth: 68, gap: 8 };
/** An iPad scales the phone's sizes up by this much (its 560 pt column against a 402 pt phone, kept moderate). */
export const IPAD_STRIP_SCALE = 1.15;

/**
 * A taller, more prominent current-exercise card (Luis, mock-up screen a: "make the current exercise card bigger, use
 * the empty space at the bottom"): the approved mock-up's sizes on phones, and the phone's scaled in proportion on an
 * iPad (half points rounded, so the type stays crisp and moderate).
 */
export function stripSizes(width: number, height: number): StripSizes {
  if (isCompact(width, height)) return SE;
  if (width < 600) return PHONE;
  const up = (n: number) => Math.round(n * IPAD_STRIP_SCALE * 2) / 2;
  return {
    ...PHONE,
    card: up(PHONE.card),
    thumb: up(PHONE.thumb),
    thumbRadius: up(PHONE.thumbRadius),
    name: up(PHONE.name),
    nameLine: up(PHONE.nameLine),
    pad: up(PHONE.pad),
    tab: up(PHONE.tab),
    tabWidth: up(PHONE.tabWidth),
    gap: up(PHONE.gap),
  };
}

/**
 * Superset footer: does "Skip superset" get its own row above Prev / Next? Always at accessibility text sizes. On a
 * compact phone (iPhone SE) also from 1.2x, the lowest size where the one-row label (between Prev and "Finish workout")
 * would have to shrink below normal size (seen at 1.35x: about 9 pt, owner look 22 Dec). Default text never stacks.
 */
export const SKIP_OWN_ROW_COMPACT_SCALE = 1.2;
export function skipOnOwnRow(fontScale: number, compact: boolean): boolean {
  if (!Number.isFinite(fontScale)) return false;
  return isLargeText(fontScale) || (compact && fontScale >= SKIP_OWN_ROW_COMPACT_SCALE);
}
