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
  /** The page's content width and, split, its two columns (logColumns): set as explicit widths, never by flex. */
  columns: { inner: number; left: number; right: number };
  /** The LAST TIME column at the app's text size (lastColumnWidth grows it with Dynamic Type on iPad). */
  lastColumn: number;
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
  // Phones get their columns in logLayoutFor (they depend on the width).
  columns: { inner: 0, left: 0, right: 0 },
  lastColumn: 66,
};

export function logLayoutFor(width: number, height: number): LogLayout {
  const base = baseLayoutFor(width, height);
  return { ...base, columns: logColumns(base, width) };
}

function baseLayoutFor(width: number, height: number): LogLayout {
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
    columns: { inner: 0, left: 0, right: 0 },
    // "LAST TIME" in the iPad's 14 pt logging caption (letter-spaced, extra bold) needs about 88 pt.
    lastColumn: 88,
  };
}

/** The exercise column's share of a split page; the sets get the rest. */
const LEFT_SHARE = 0.42;

/**
 * The page's content width on a window this wide, and in a split layout its two columns (the bottom button and the
 * Undo bar line up with the sets column, so they are worked out here rather than by flex).
 */
export function logColumns(layout: Pick<LogLayout, 'maxWidth' | 'gutter' | 'split' | 'columnGap'>, windowWidth: number): { inner: number; left: number; right: number } {
  const inner = Math.max(0, Math.min(layout.maxWidth, windowWidth - 2 * layout.gutter));
  if (!layout.split) return { inner, left: inner, right: inner };
  const left = Math.round((inner - layout.columnGap) * LEFT_SHARE);
  return { inner, left, right: inner - layout.columnGap - left };
}

/** One note in the iPad note card: the workout's, or one exercise's (on a superset, with its number and name). */
export type NoteItem = { text: string | null; exerciseIndex?: number; name?: string };

/**
 * The iPad note card's contents (luca-batch-1 item 5): the coach's notes, blank ones dropped, and the last-time line.
 * `last`: the model's "Last: 55 lb × 10" → "Last time: 55 lb × 10"; null → "Last time: first time", but only once last
 * results have loaded (`lastLoaded`): while they load, or when loading failed (offline), there is no line, never a
 * false "first time";
 * `showLast: false` (a superset page) → no line. Null when there is nothing to show (no card).
 */
export function noteCard(input: { notes: NoteItem[]; last: string | null; lastLoaded: boolean; showLast?: boolean }): {
  notes: Array<NoteItem & { text: string }>;
  lastTime: string | null;
} | null {
  const notes = input.notes
    .map((n) => ({ ...n, text: n.text?.trim() ?? '' }))
    .filter((n) => n.text !== '');
  const lastTime =
    input.showLast === false
      ? null
      : input.last
        ? input.last.replace(/^Last:\s*/, 'Last time: ')
        : input.lastLoaded
          ? 'Last time: first time'
          : null;
  return notes.length === 0 && lastTime === null ? null : { notes, lastTime };
}

/**
 * The LAST TIME column's width at this Dynamic Type size. The phone keeps its fixed 66 pt (unchanged); on iPad it
 * grows with the text, up to `maxScale` (the heading's own cap), so "LAST TIME" never truncates.
 */
export function lastColumnWidth(layout: Pick<LogLayout, 'tablet' | 'lastColumn'>, fontScale: number, maxScale: number): number {
  if (!layout.tablet) return layout.lastColumn;
  return Math.ceil(layout.lastColumn * Math.min(Math.max(fontScale, 1), maxScale));
}
