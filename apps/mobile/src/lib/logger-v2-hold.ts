// Logger v2: which step the screen shows. Pure, so tested (review of #140, finding 1).
//
// A page's opening step (shared openingStop: a superset at the set after the last tick) is worked out ONCE, when the
// page is entered (start, resume, the overview, a deep link), and then held; from there only a move (Prev, Next, a
// swipe, a side card, the auto-advance) changes it. Worked out again on every render, each ✓ would jump the screen
// with no "Stay" pause, and the last ✓ of a superset would snap back to round 1, exercise 1.
import { openingStop, settleStop, type Stop, type WorkoutLogDoc } from '@caltracker/shared';

/**
 * `held`: the step held so far (null before any). Returns the step to show and, when the page was just entered, the
 * step to hold from now on (null: keep `held`).
 */
export function stepOnScreen(held: Stop | null, log: WorkoutLogDoc, blockOrder: readonly number[], blockIndex: number): { at: Stop | null; hold: Stop | null } {
  if (held && held.blockIndex === blockIndex) return { at: settleStop(log, blockOrder, held) ?? held, hold: null };
  const open = openingStop(log, blockOrder, blockIndex);
  return { at: open ? (settleStop(log, blockOrder, open) ?? open) : null, hold: open };
}
