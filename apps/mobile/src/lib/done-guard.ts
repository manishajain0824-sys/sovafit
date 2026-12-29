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

/**
 * ✓ with its light buzz at the press instead of after the save. The edit is tried on the log on screen first: when it
 * ticks a set there, the buzz goes at once. When it doesn't (a number typed a moment ago isn't on screen yet), the buzz
 * waits for the save, which works from the stored log. Never two, and none for a set that can't be ticked.
 */
export async function tickWithTap<L>({ shown, edit, count, save, tap }: { shown: L; edit: (l: L) => L; count: (l: L) => number; save: (edit: (l: L) => L) => Promise<boolean>; tap: () => void }): Promise<void> {
  const ticks = count(edit(shown)) > count(shown);
  if (ticks) tap();
  const ticked = await save(edit);
  if (ticked && !ticks) tap();
}
