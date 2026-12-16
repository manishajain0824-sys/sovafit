// The logger's small stopwatch between History and Notes (coach feedback 8 Dec: "so clients can time their
// exercise"). Start / pause / reset; it counts from the clock, so it keeps time while the phone is locked or the app is
// in the background. Kept in memory only, for the screen's life (it is a tool, not part of the log). Pure, so tested.

/** `since`: when it was last started (ms), null while stopped; `carried`: the time counted before that. */
export type Stopwatch = { since: number | null; carried: number };

export const STOPWATCH_IDLE: Stopwatch = { since: null, carried: 0 };

export function stopwatchMs(s: Stopwatch, nowMs: number): number {
  return s.carried + (s.since === null ? 0 : Math.max(0, nowMs - s.since));
}

/** Start when stopped, pause when running. */
export function stopwatchToggle(s: Stopwatch, nowMs: number): Stopwatch {
  return s.since === null ? { since: nowMs, carried: s.carried } : { since: null, carried: stopwatchMs(s, nowMs) };
}

export function stopwatchReset(): Stopwatch {
  return STOPWATCH_IDLE;
}

/** "0:09", "1:15", "1:01:01". */
export function stopwatchLabel(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
