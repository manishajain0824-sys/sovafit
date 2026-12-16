// A set box's tap focuses it and opens the keypad. On Android a sideways swipe that starts on a box (to reveal the
// row's Delete, or to change step) could still end in the box's onPress, so the keypad opened over the bottom bar
// (Android device check, 8 Dec 2026). Pure: the box passes where the finger went down and where it lifted.

/** A finger that moved sideways further than this (pt) was swiping, not tapping. The row's swipe starts at 8 pt. */
export const TAP_SLOP = 10;

export type Point = { x: number; y: number };

/**
 * Whether a press that ended should count as a tap on the box. Android only: elsewhere the swipe already cancels the
 * press, so every press that reaches here is a tap (iOS unchanged). A missing start (no press-in seen) counts as a tap.
 */
export function pressIsTap(platform: string, start: Point | null, end: Point): boolean {
  if (platform !== 'android' || start === null) return true;
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  return !(dx > TAP_SLOP && dx > dy);
}
