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
