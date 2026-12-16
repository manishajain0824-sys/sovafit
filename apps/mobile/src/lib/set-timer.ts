// The logger's set TIMER (Luis #72): a countdown from a picked time, next to the stopwatch. In memory for the screen's
// life; it counts from the clock, so it keeps time with the phone locked. Pure, so tested.

/** `endsAt`: when it reaches zero (ms), null while idle; `total`: the picked time (s), to show and restart. */
export type SetTimer = { endsAt: number | null; total: number };

export const SET_TIMER_IDLE: SetTimer = { endsAt: null, total: 0 };

export const setTimerStart = (seconds: number, nowMs: number): SetTimer =>
  seconds > 0 ? { endsAt: nowMs + seconds * 1000, total: seconds } : SET_TIMER_IDLE;

/** Whole seconds left (rounded up, so "0:01" shows until it is really done); 0 when idle or done. */
export function setTimerLeft(t: SetTimer, nowMs: number): number {
  return t.endsAt === null ? 0 : Math.max(0, Math.ceil((t.endsAt - nowMs) / 1000));
}

export const setTimerDone = (t: SetTimer, nowMs: number): boolean => t.endsAt !== null && nowMs >= t.endsAt;
