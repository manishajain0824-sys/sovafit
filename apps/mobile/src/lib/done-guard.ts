// Keeps a fast double tap on ✓ from ticking and then unticking a set. Pure: the screen keeps `last` in a ref.

/** Taps closer together than this are one tap. */
export const REPEAT_MS = 500;

/** The set just ticked or unticked and when (epoch ms). */
export type LastDone = { setId: string; at: number } | null;

/** ✓: a second tap on the same row within the moment is the same tap (it would untick it again). */
export function ignoreTick(last: LastDone, setId: string, now: number): boolean {
  return last !== null && last.setId === setId && now - last.at < REPEAT_MS;
}

/**
 * Add set, Add round and Drop set: true when this is the repeat of a tap on the same button (a fast double tap would
 * add two sets). Records the tap otherwise. Another button, or the same one after the moment, goes through.
 */
export function repeatTap(ref: { current: LastDone }, key: string, now: number): boolean {
  if (ignoreTick(ref.current, key, now)) return true;
  ref.current = { setId: key, at: now };
  return false;
}
