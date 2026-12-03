// Logger v2 (who sees it: lib/logger-v2-flag.ts): where its page settles once the keypad closes. Pure, so tested.

/**
 * The new logger puts the page back where it was before the keypad came up (the Fable device review found it left
 * scrolled, slicing the icon bar under the strip), never past the end of the page. Null: nothing to move.
 */
export function offsetAfterKeyboard(before: number | null, current: number, max: number): number | null {
  const to = Math.max(0, Math.min(before ?? 0, max));
  return Math.abs(to - current) < 1 ? null : to;
}
