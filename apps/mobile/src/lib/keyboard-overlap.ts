/**
 * How much of a view the keyboard covers: its bottom edge in window coordinates minus the keyboard's top. Never
 * negative (the keyboard sits below the view: a tab bar or the home indicator is in between). Used by KeyboardAvoid.
 */
export function keyboardOverlap(viewTop: number, viewHeight: number, keyboardTop: number): number {
  return Math.max(0, Math.round(viewTop + viewHeight - keyboardTop));
}
