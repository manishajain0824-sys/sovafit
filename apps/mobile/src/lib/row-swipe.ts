// The sums behind a row that swipes left to a red button (Food lists: Remove; the logger: Delete set). Pure, so tested.

/** The width of the red panel, the same as the logger's "Delete set". */
export const SWIPE_PANEL = 112;

/** Where the row may come to rest: closed, or with the whole panel showing. */
export const SWIPE_RESTS = [0, SWIPE_PANEL];

/** Whether a row let go (or stopped) here ends open: past half the panel. */
export const restsOpen = (at: number): boolean => at > SWIPE_PANEL / 2;

/** Whether a row at rest is fully closed, so the panel behind it can go. */
export const restsClosed = (at: number): boolean => at < 1;

/** Where a row that stopped at `at` still has to go: the nearer rest, or null when it is already at one. */
export const settlesTo = (at: number): number | null => {
  const to = restsOpen(at) ? SWIPE_PANEL : 0;
  return Math.abs(at - to) < 1 ? null : to;
};

/** The logger's set row let go at `to` (0 closed, minus the width open): open past half way or on a quick flick left. */
export const setSwipeOpens = (to: number, vx: number, width: number): boolean => to < -width / 2 || vx < -0.5;
