// The ‹ › Done bar above the logger's number pad (components/log/set-table.tsx, KeyboardBar): when it shows and which
// box ‹ and › move to. Pure, so both platforms share one tested rule.

/**
 * Whether the bar is drawn: a box has the cursor and the keypad's top is above the logging screen's bottom.
 * iOS: only in a full-screen app (the keypad's frame is in screen points; not in iPad Split View or Stage Manager).
 * Android: the window's height leaves out the system bars on some phones, so only its width is compared (a split-screen
 * window is narrower); the keypad's top there comes from keyboardDidShow (Android has no keyboardWill* events).
 */
export function keyboardBarShown(o: {
  os: string;
  window: { width: number; height: number };
  screen: { width: number; height: number };
  keyboardTop: number | null;
  layerBottom: number | null;
  focused: boolean;
}): boolean {
  if (o.os !== 'ios' && o.os !== 'android') return false;
  const sameWidth = Math.round(o.window.width) === Math.round(o.screen.width);
  const fullScreen = o.os === 'android' ? sameWidth : sameWidth && Math.round(o.window.height) === Math.round(o.screen.height);
  return fullScreen && o.focused && o.keyboardTop !== null && o.layerBottom !== null && o.keyboardTop < o.layerBottom;
}

/** The box after (+1) or before (-1) `here` on the same page, in page order, or null at either end. */
export function fieldNeighbour<F extends { page: number; order: number }>(fields: Iterable<F>, here: F, delta: -1 | 1): F | null {
  const same = [...fields].filter((f) => f.page === here.page).sort((a, b) => a.order - b.order);
  const i = same.findIndex((f) => f.order === here.order);
  if (i < 0) return null;
  return same[i + delta] ?? null;
}
