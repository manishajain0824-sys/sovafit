/** From this system text scale (iOS accessibility sizes) the grids reflow to one column instead of squeezing words. */
export const LARGE_TEXT_SCALE = 1.5;

/** True when the phone's text size is large enough that rows and grids must stack. Normal sizes are never large. */
export function isLargeText(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= LARGE_TEXT_SCALE;
}

/** Big headings stop growing here, so a one-word title ("Notifications") fits a phone line instead of breaking mid-word. */
export const TITLE_MAX_SCALE = 1.35;

/** Rows of text next to controls: at large text they wrap onto a second line instead of squeezing the text. */
export function wrapWhenLarge(large: boolean): { flexWrap?: 'wrap'; rowGap?: number } {
  return large ? { flexWrap: 'wrap', rowGap: 4 } : {};
}

/** The comment box and its Post button sit side by side; at large text the button drops below so the box keeps its width. */
export function composerDirection(large: boolean): 'row' | 'column' {
  return large ? 'column' : 'row';
}

/** A row whose parts no longer fit side by side at large text: the parts go one under the other, left-aligned. */
export function stackWhenLarge(large: boolean): { flexDirection?: 'column'; alignItems?: 'flex-start' } {
  return large ? { flexDirection: 'column', alignItems: 'flex-start' } : {};
}

/** For a child that was `flex: 1` in a row: in the stacked column it keeps its own height and the full width. */
export function stackedFill(large: boolean): { flex?: 0; alignSelf?: 'stretch' } {
  return large ? { flex: 0, alignSelf: 'stretch' } : {};
}

/** The Add pill when its words wrap at large text: more room at the sides and top so wrapped words clear the round ends. */
export function addPillLargeStyle(large: boolean): { paddingHorizontal?: number; paddingVertical?: number } {
  return large ? { paddingHorizontal: 28, paddingVertical: 10 } : {};
}

/**
 * A one-word button label ("Continue") at large text shrinks to fit its line instead of breaking inside the word.
 * Several-word labels already wrap between words; at normal sizes nothing changes.
 */
export function buttonLabelFit(title: string, large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  if (!large || /\s/.test(title.trim())) return {};
  return { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 };
}

/**
 * A one-word screen title ("Consistency") at large text shrinks to fit its line instead of breaking inside the word.
 * Titles of several words already wrap between words; at normal sizes nothing changes.
 */
export function titleFit(title: string, large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  return buttonLabelFit(title, large);
}

/**
 * A big number that stays on one line at large text ("12h 40m" on History): it shrinks to its line instead of ending
 * in "…". At normal sizes nothing changes.
 */
export function numberFit(large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  return large ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 } : {};
}

// ---- Workout Summary at large text (spec 2026-12-26-largest-text-summary) ----

/** From this scale the summary's exercise rows use the stacked layout (name on its own line); the whole list switches together. */
export const STACK_ROWS_SCALE = 1.1;

/** True from font scale 1.1: the Exercise progress rows stack. Never true for bad values. */
export function isStackedRows(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= STACK_ROWS_SCALE;
}

/** Most of the summary's words stop growing here, so a long exercise name still fits a small phone. */
export const SUMMARY_MAX_SCALE = 2.6;

/** The result card's ring: as today (92, stroke 9) below large text, both scaled together to 170 from it. */
export function summaryRing(large: boolean): { size: number; stroke: number } {
  return large ? { size: 170, stroke: (9 * 170) / 92 } : { size: 92, stroke: 9 };
}

/** The words inside the ring: never grow below large text; stop at 1.8 (66 of the 68 px inside the ring) from it. */
export function ringWordsMaxScale(large: boolean): number {
  return large ? 1.8 : 1;
}

/** Total load bars: widths 34 / 44 as today; x1.5 (51 / 66, heights and arrow too) at large text. */
export function compareBars(large: boolean): { last: number; now: number; scale: number } {
  return large ? { last: 51, now: 66, scale: 1.5 } : { last: 34, now: 44, scale: 1 };
}

const NBSP = '\u00A0';
/** A number and its unit stay on one line: "12,480 lb". */
export function keepTogether(text: string): string {
  return text.replace(/ /g, NBSP);
}

/** "× 8" never splits, so the reps don't land alone on a line; the line may still break before the ×. */
export function keepRepsTogether(detail: string): string {
  return detail.replace(/× (\d)/g, `×${NBSP}$1`);
}

/** In "Last 50 lb × 10": "50 lb" and "× 10" each stay in one piece; the line may still break between them. */
export function keepSetTogether(detail: string): string {
  return keepRepsTogether(detail.replace(/(\d[\d.,]*) (lb|kg)\b/g, `$1${NBSP}$2`));
}
