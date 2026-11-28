// How big the logging screen draws on this window (iPad logger layout, coach feedback 2026-11-28: "client layout for
// iPad is a bit off"). A phone keeps the layout it has; an iPad gets a wider centred column with bigger rows, and in
// landscape two columns: the exercise on the left, its sets on the right.
import { breakpoints, tapTarget } from '@caltracker/design-tokens';
import { contentMaxWidth, tabletColumnMaxWidth } from '../theme/theme';

/** The logger's column on an iPad held upright (ui-rules §1.5: forms and feeds ≤ 640–760). */
export const LOG_COLUMN_TABLET = tabletColumnMaxWidth;
/** Two columns from this window width, when it is wider than tall (iPad landscape; not Split View halves). */
export const LOG_SPLIT_MIN_WIDTH = breakpoints.split;
/** Both columns and the gap between them, at most. */
export const LOG_SPLIT_MAX_WIDTH = 1120;
/** The column widest a phone's logger gets. */
const PHONE_COLUMN = contentMaxWidth;

export type LogLayout = {
  tablet: boolean;
  /** Two columns: the exercise (photo, chips, notes, tools) on the left, its sets on the right. */
  split: boolean;
  /** The widest the page's content gets: the one column, or both columns with their gap. */
  maxWidth: number;
  /** The one centred column, for screens that never split (section start, overview, summary): 480, iPad 720. */
  column: number;
  /** Space between the two columns (split only). */
  columnGap: number;
  /** Side padding of the page. */
  gutter: number;
  /** A number box's and the ✓'s height (the ✓ is round: also its width). */
  box: number;
  /** The typed number in a box. */
  number: number;
  /** The exercise's name at the top of the page. */
  name: number;
  /** The exercise's photo beside its name. */
  demo: number;
  /** The photo on a superset's exercise row. */
  slimDemo: number;
};

/** The phone's sizes: exactly what the logger drew before the iPad layout (TH6: 54 pt boxes, 24 pt numbers). */
export const PHONE_LOG_LAYOUT: LogLayout = {
  tablet: false,
  split: false,
  maxWidth: PHONE_COLUMN,
  column: PHONE_COLUMN,
  columnGap: 0,
  gutter: 16,
  box: tapTarget.logging,
  number: 24,
  name: 24,
  demo: 64,
  slimDemo: 48,
};

export function logLayoutFor(width: number, height: number): LogLayout {
  if (width < breakpoints.tablet) return PHONE_LOG_LAYOUT;
  const split = width >= LOG_SPLIT_MIN_WIDTH && width > height;
  return {
    tablet: true,
    split,
    maxWidth: split ? LOG_SPLIT_MAX_WIDTH : LOG_COLUMN_TABLET,
    column: LOG_COLUMN_TABLET,
    columnGap: split ? 40 : 0,
    gutter: 24,
    box: 64,
    number: 28,
    name: 28,
    demo: 88,
    slimDemo: 60,
  };
}

/** The exercise column's share of a split page; the sets get the rest. */
const LEFT_SHARE = 0.42;

/**
 * The page's content width on a window this wide, and in a split layout its two columns (the bottom button and the
 * Undo bar line up with the sets column, so they are worked out here rather than by flex).
 */
export function logColumns(layout: LogLayout, windowWidth: number): { inner: number; left: number; right: number } {
  const inner = Math.max(0, Math.min(layout.maxWidth, windowWidth - 2 * layout.gutter));
  if (!layout.split) return { inner, left: inner, right: inner };
  const left = Math.round((inner - layout.columnGap) * LEFT_SHARE);
  return { inner, left, right: inner - layout.columnGap - left };
}

/**
 * The iPad note card's lines (luis-batch-1 item 5): the coach's notes (the workout's, on its first page, and this
 * exercise's) and "Last time: 55 lb × 10". Null when there is nothing to show (no card).
 */
export function noteCard(input: {
  workoutNote: string | null;
  exerciseNote: string | null;
  /** The model's "Last: 55 lb × 10", or null. */
  lastLine: string | null;
}): { notes: string[]; lastTime: string | null } | null {
  const notes = [input.workoutNote, input.exerciseNote].map((n) => n?.trim() ?? '').filter((n) => n !== '');
  const lastTime = input.lastLine ? input.lastLine.replace(/^Last:\s*/, 'Last time: ') : null;
  return notes.length === 0 && lastTime === null ? null : { notes, lastTime };
}
