/** How long a toast takes to fade in and out (audit D1: it used to vanish at once). */
export const TOAST_FADE_IN_MS = 180;
export const TOAST_FADE_OUT_MS = 150;
/** Room between a floating toast and the tab bar, footer or home indicator under it (space[4]). */
export const TOAST_GAP = 16;

/** Fade lengths; with Reduce Motion the toast appears and goes at once. */
export function toastFade(reduceMotion: boolean): { inMs: number; outMs: number } {
  return reduceMotion ? { inMs: 0, outMs: 0 } : { inMs: TOAST_FADE_IN_MS, outMs: TOAST_FADE_OUT_MS };
}

/**
 * The floating toast's distance from the bottom of the screen's content area. The tab bar and a pinned footer already
 * keep clear of the home indicator; otherwise the toast clears it itself.
 */
export function toastBottom({ inTabs, hasFooter, bottomInset }: { inTabs: boolean; hasFooter: boolean; bottomInset: number }): number {
  return TOAST_GAP + (inTabs || hasFooter ? 0 : bottomInset);
}
