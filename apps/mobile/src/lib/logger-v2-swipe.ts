// Logger v2: a sideways swipe anywhere on the step's body (the Sets card, History | Notes, the page around them)
// moves exactly ONE step, like Prev / Next, never a whole block (owner, 1 Dec 2026). Pure, so tested; the page's pan
// handler uses it. Set rows keep their own swipe (Delete, by capture), and the strip / single header keep their pager.

/** A move past this, clearly sideways, is a step swipe (not a tap or a scroll). */
export const SWIPE_CLAIM = 24;
/** On release: this far, or this quick, moves a step. */
export const SWIPE_STEP = 60;
export const SWIPE_VELOCITY = 0.5;

/** Whether a move is a sideways swipe to claim (more than 1.5× as sideways as up or down). */
export function claimsSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > SWIPE_CLAIM && Math.abs(dx) > Math.abs(dy) * 1.5;
}

/** Which way a released swipe moves: 1 next (finger to the left), -1 previous, 0 none. */
export function swipeStep(dx: number, dy: number, vx: number): -1 | 0 | 1 {
  if (Math.abs(dx) <= Math.abs(dy) * 1.5) return 0;
  if (dx <= -SWIPE_STEP || (dx < -SWIPE_CLAIM && vx <= -SWIPE_VELOCITY)) return 1;
  if (dx >= SWIPE_STEP || (dx > SWIPE_CLAIM && vx >= SWIPE_VELOCITY)) return -1;
  return 0;
}
