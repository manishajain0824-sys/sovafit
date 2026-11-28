/**
 * How much of a view the keyboard covers: its bottom edge in window coordinates minus the keyboard's top. Never
 * negative (the keyboard sits below the view: a tab bar or the home indicator is in between). Used by KeyboardAvoid.
 */
export function keyboardOverlap(viewTop: number, viewHeight: number, keyboardTop: number): number {
  return Math.max(0, Math.round(viewTop + viewHeight - keyboardTop));
}

/**
 * KeyboardAvoid's bottom padding when what it holds runs to the bottom of the screen (a pushed screen, no tab bar):
 * clear of the home indicator while the keyboard is down, straight on the keyboard once it is up. The keyboard covers
 * the home indicator, so the two are never added (that would leave a gap above the keyboard).
 */
export function bottomPad(overlap: number, safeAreaBottom: number): number {
  return Math.max(overlap, safeAreaBottom);
}
