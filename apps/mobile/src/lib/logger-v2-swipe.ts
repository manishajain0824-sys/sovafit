// Logger v2: a sideways swipe on the step's body (the Sets card, History | Notes, the page around them) moves exactly
// ONE step, like Prev / Next, never a whole block (owner, 1 Dec 2026). Pure, so tested; the page's pan handler uses it.
//
// Who wins the finger (review of #142):
// - The handler sits OUTSIDE the page's vertical ScrollView and claims in the capture phase, early (8 pt sideways,
//   before the ScrollView's first scroll event at about 10 pt, which would otherwise keep the touch), and only while
//   the move stays within 12 pt up or down and is clearly sideways. A vertical scroll is never claimed.
// - Never while a finger is on a set row (the row's own swipe: Delete leftward; a rightward swipe on a closed row
//   comes back as the row's "page back", which moves one step back).
// - The handler wraps the whole step (strip / single header too): there is no other pager to move a second step.

/** Sideways distance at which the body claims the swipe (a tap that moves this far is not a tap). */
export const SWIPE_CLAIM_X = 8;
/** Past this much up or down, it is a scroll, never a step swipe. */
export const SWIPE_FAIL_Y = 12;
/** On release: this far, or this quick, moves a step. */
export const SWIPE_STEP = 60;
export const SWIPE_VELOCITY = 0.5;

/** Whether to claim the move as a step swipe: clearly sideways, early, and not on a set row. */
export function claimsSwipe(dx: number, dy: number, onRow = false): boolean {
  if (onRow) return false;
  return Math.abs(dx) >= SWIPE_CLAIM_X && Math.abs(dy) < SWIPE_FAIL_Y && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** Which way a released swipe moves: 1 next (finger to the left), -1 previous, 0 none. Exactly one step either way. */
export function swipeStep(dx: number, dy: number, vx: number): -1 | 0 | 1 {
  if (Math.abs(dx) <= Math.abs(dy) * 1.5) return 0;
  if (dx <= -SWIPE_STEP || (dx < -SWIPE_CLAIM_X * 3 && vx <= -SWIPE_VELOCITY)) return 1;
  if (dx >= SWIPE_STEP || (dx > SWIPE_CLAIM_X * 3 && vx >= SWIPE_VELOCITY)) return -1;
  return 0;
}
