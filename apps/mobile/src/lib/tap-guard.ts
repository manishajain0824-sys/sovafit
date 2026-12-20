/** A second tap this soon after the first is a double tap, not a new intent (audit D6). */
export const PUSH_ONCE_MS = 500;

/** Monotonic clock (performance.now), so a change to the phone's clock never blocks or lets through a tap. Returns allow(): true for the first call, then false until windowMs have passed since the last allowed call. */
export function createTapGuard(windowMs: number = PUSH_ONCE_MS, now: () => number = () => performance.now()): () => boolean {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const t = now();
    if (t - last < windowMs) return false;
    last = t;
    return true;
  };
}
