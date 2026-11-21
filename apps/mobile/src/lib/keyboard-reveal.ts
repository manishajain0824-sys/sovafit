// How far a logging page scrolls when a number box is focused with the keypad up (approved LG2 board): once, and only
// when needed, so the focused row and the row after it sit above the ‹ › Done bar. A box already in view never moves:
// a tap must land on the box under the finger, not on one the list slid there. Pure.

/** Room kept above a focused box's top, under the header. */
export const REVEAL_TOP_MARGIN = 12;

/**
 * The scroll (positive = content up) that brings `bottom` (the focused row's next row, else the focused box itself)
 * above `limit` (the bar's top less a gap), without pushing the focused box above `viewTop`. A box hidden above the
 * page's top (‹ back to a row scrolled away) comes down into view. All in window points.
 */
export function revealDelta(o: { focusTop: number; bottom: number; viewTop: number; limit: number }): number {
  const room = o.focusTop - o.viewTop - REVEAL_TOP_MARGIN;
  if (room < 0) return room;
  if (o.bottom <= o.limit) return 0;
  return Math.min(o.bottom - o.limit, room);
}
