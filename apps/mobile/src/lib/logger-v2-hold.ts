// Logger v2: which step the screen shows. Pure, so tested (review of #140, finding 1 and minor 1).
//
// A page's opening step (shared openingStop: a superset at the set after the last tick) is worked out ONCE, when the
// page is entered (start, resume, the overview, a deep link), and then held; from there only a move (Prev, Next, a
// swipe, a side card, the auto-advance) changes it. Worked out again on every render, each ✓ would jump the screen
// with no "Stay" pause, and the last ✓ of a superset would snap back to round 1, exercise 1.
//
// The held step carries its block's id, not only its position: removing an earlier exercise or block shifts the
// positions, and a step held by position alone would then point at a different block.
import { openingStop, settleStop, type Stop, type WorkoutLogDoc } from '@caltracker/shared';

/** A held step and the id of the block it is on. */
export type HeldStop = { stop: Stop; blockId: string };

/** Holds `stop` with its block's id (null when the block is gone). */
export function holdStop(log: WorkoutLogDoc, stop: Stop): HeldStop | null {
  const block = log.blocks[stop.blockIndex];
  return block ? { stop, blockId: block.id } : null;
}

/**
 * `held`: the step held so far (null before any). Returns the step to show and, when the page was just entered (or
 * the held block is no longer this page's), the step to hold from now on (null: keep `held`).
 */
export function stepOnScreen(held: HeldStop | null, log: WorkoutLogDoc, blockOrder: readonly number[], blockIndex: number): { at: Stop | null; hold: HeldStop | null } {
  const block = log.blocks[blockIndex];
  if (held && block && held.blockId === block.id) {
    // The same block, wherever it now sits.
    const stop = { ...held.stop, blockIndex };
    return { at: settleStop(log, blockOrder, stop) ?? stop, hold: held.stop.blockIndex === blockIndex ? null : { stop, blockId: block.id } };
  }
  const open = openingStop(log, blockOrder, blockIndex);
  return { at: open ? (settleStop(log, blockOrder, open) ?? open) : null, hold: open ? holdStop(log, open) : null };
}
