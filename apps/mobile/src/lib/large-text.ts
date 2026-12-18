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
