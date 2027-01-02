/** Android-only layout rules (pure, so they are tested without a renderer). iPhone gets null from each: unchanged. */

/** The tab labels' text-size cap (iOS's own tab bar does the same). */
export const TAB_LABEL_MAX_SCALE = 1.4;

/**
 * The tab bar's height on Android. The stock bar is 49 + the bottom inset, too short for our icon pill and label: they ran
 * into the inset, which with 3-button navigation is the system buttons (half-hidden labels, 31 Dec walk).
 */
export function androidTabBarHeight(os: string, bottomInset: number, fontScale: number, labelSize: number): number | null {
  if (os !== 'android' || bottomInset <= 0) return null;
  // Tab padding 5, icon pill 30, label margin 4, one label line, tab padding 5.
  const line = Math.ceil(labelSize * Math.min(fontScale, TAB_LABEL_MAX_SCALE) * 1.5);
  return bottomInset + 5 + 30 + 4 + line + 5;
}

/** One-line labels that shrink rather than cut off, for Android with bigger text. */
export function androidFitProps(os: string, fontScale: number) {
  return os === 'android' && fontScale > 1.15 ? ({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75 } as const) : null;
}

/** Lines under a You tile's number: Android's bigger text needs a third ("...starts your streak" was cut). */
export const androidSubLines = (os: string, fontScale: number): number => (os === 'android' && fontScale > 1.15 ? 3 : 2);
