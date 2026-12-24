// Logger v2: the move after a tick in a superset ("Moving to … Stay"). Where to is shared advanceAfterTick; here is when
// it is offered, and what becomes of it while it waits. Pure, so tested.
import { advanceAfterTick, loggerStops, stopKey, type Stop, type WorkoutLogDoc } from '@caltracker/shared';

/** A ✓ just tapped, not seen in the log yet: the step it was tapped on, the set, and when. */
export type PendingTick = { from: string; setId: string; at: number };
/** A move about to happen: from which step, to which, and the tick it came from. */
export type OfferedMove = { to: Stop; from: string; setId: string };

/** A tick not seen in the log within this long is dropped (a dialog took over, or it failed). */
export const PENDING_TICK_MS = 5000;

const isTicked = (log: WorkoutLogDoc, setId: string) =>
  log.blocks.some((b) => b.exercises.some((e) => e.sets.some((s) => s.id === setId && s.completedAt !== null)));

/**
 * What a pending tick comes to with the log as it is now: still waiting for the log (`pending` kept), a move, or
 * nothing. Decided once, when the tick lands: a drop deleted later never moves the screen by itself (MJ, 24 Dec 2026).
 */
export function settleTick(
  log: WorkoutLogDoc,
  blockOrder: readonly number[],
  at: Stop,
  pending: PendingTick,
  nowMs: number,
): { pending: PendingTick | null; move: OfferedMove | null } {
  if (pending.from !== stopKey(at) || nowMs - pending.at > PENDING_TICK_MS) return { pending: null, move: null };
  if (!isTicked(log, pending.setId)) return { pending, move: null };
  const to = advanceAfterTick(log, blockOrder, at, pending.setId);
  return { pending: null, move: to ? { to, from: pending.from, setId: pending.setId } : null };
}

/**
 * The waiting move worked out again from the newest log (another set ticked, a tick taken back, a drop added during
 * "Moving to …"): the same object when nothing changed, null when the screen should stay.
 */
export function refreshMove(log: WorkoutLogDoc, blockOrder: readonly number[], at: Stop, move: OfferedMove): OfferedMove | null {
  if (move.from !== stopKey(at)) return null;
  const to = advanceAfterTick(log, blockOrder, at, move.setId);
  if (!to) return null;
  return stopKey(to) === stopKey(move.to) ? move : { ...move, to };
}

/** Which way a move slides: Next's way to a step further along the path, Prev's to one before. */
export function wayTo(log: WorkoutLogDoc, blockOrder: readonly number[], from: Stop, to: Stop): -1 | 1 {
  const keys = loggerStops(log, blockOrder).map(stopKey);
  return keys.indexOf(stopKey(to)) > keys.indexOf(stopKey(from)) ? 1 : -1;
}
