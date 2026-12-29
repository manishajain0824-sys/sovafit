// The logger's small stopwatch between History and Notes (coach feedback 8 Dec: "so clients can time their
// exercise"). Start / pause / reset; it counts from the clock, so it keeps time while the phone is locked or the app is
// in the background. Kept in memory only, for the screen's life (it is a tool, not part of the log). Pure, so tested.
// Laps (MJ, 28 Dec 2026): a Lap tap marks the stopwatch's total at that moment. They live in the same state, so they
// keep with the time through Close, steps and the background, and go with it when the workout screen goes.

import { isLargeText } from './large-text';

/**
 * `since`: when it was last started (ms), null while stopped; `carried`: the time counted before that.
 * `laps`: the stopwatch's total (ms) at each Lap tap, oldest first; missing on a state made before laps.
 * `swappedAt`: when the buttons last changed their meaning (Pause, Reset), for `stopwatchPress`.
 */
export type Stopwatch = { since: number | null; carried: number; laps?: readonly number[]; swappedAt?: number };

export const STOPWATCH_IDLE: Stopwatch = { since: null, carried: 0 };

export function stopwatchMs(s: Stopwatch, nowMs: number): number {
  return s.carried + (s.since === null ? 0 : Math.max(0, nowMs - s.since));
}

/** Start when stopped, pause when running. */
export function stopwatchToggle(s: Stopwatch, nowMs: number): Stopwatch {
  return s.since === null ? { ...s, since: nowMs } : { ...s, since: null, carried: stopwatchMs(s, nowMs) };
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

/** A Lap tap sooner than this after the last mark is ignored: a double tap, and no "0:00" rows. */
export const MIN_LAP_MS = 1000;

/** The lap marks, oldest first. A state without them, or with anything else there, has none (never throws). */
export function stopwatchLaps(s: Stopwatch): readonly number[] {
  const laps: unknown = s.laps;
  return Array.isArray(laps) ? laps.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0) : [];
}

/** Lap: marks the total now. Only while it runs, and not within a second of the last mark. */
export function stopwatchLap(s: Stopwatch, nowMs: number): Stopwatch {
  if (s.since === null) return s;
  const laps = stopwatchLaps(s);
  const total = stopwatchMs(s, nowMs);
  if (total - (laps[laps.length - 1] ?? 0) < MIN_LAP_MS) return s;
  return { ...s, laps: [...laps, total] };
}

const wholeSeconds = (ms: number): number => Math.floor(Math.max(0, ms) / 1000);
const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "44 seconds", "2 minutes 17 seconds", "1 hour 1 minute 1 second" (for VoiceOver). */
export function spokenSeconds(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const parts = [h > 0 ? unit(h, 'hour') : '', m > 0 ? unit(m, 'minute') : '', sec > 0 ? unit(sec, 'second') : ''].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : '0 seconds';
}

/** One row of the lap list. `current`: the lap being timed, while the stopwatch runs. */
export type LapRow = { n: number; time: string; total: string; current: boolean; spoken: string };

/**
 * The lap list, newest first; empty until the first Lap tap. On top is the lap being timed (it has no mark yet): it
 * counts while the stopwatch runs and stays while paused, unless it has not reached a second (Lap, then Pause at once).
 * A lap's time is the difference of the SHOWN whole seconds, so the Time column always adds up to Total.
 */
export function stopwatchLapRows(s: Stopwatch, nowMs: number): LapRow[] {
  const laps = stopwatchLaps(s);
  if (laps.length === 0) return [];
  const running = s.since !== null;
  const last = laps[laps.length - 1] ?? 0;
  // Never under the last mark (a clock set back while it runs).
  const total = Math.max(stopwatchMs(s, nowMs), last);
  const row = (n: number, fromMs: number, toMs: number, current: boolean): LapRow => {
    const seconds = Math.max(0, wholeSeconds(toMs) - wholeSeconds(fromMs));
    // No time in the words while it counts: VoiceOver would read it out every second.
    const spoken = current ? `Lap ${n}, being timed` : `Lap ${n}, ${spokenSeconds(seconds)}, total ${spokenSeconds(wholeSeconds(toMs))}`;
    return { n, time: stopwatchLabel(seconds * 1000), total: stopwatchLabel(toMs), current, spoken };
  };
  const rows: LapRow[] = [];
  if (running || wholeSeconds(total) > wholeSeconds(last)) rows.push(row(laps.length + 1, last, total, running));
  for (let i = laps.length - 1; i >= 0; i--) rows.push(row(i + 1, i > 0 ? (laps[i - 1] ?? 0) : 0, laps[i] ?? 0, false));
  return rows;
}

/**
 * How long a button that has just changed its meaning ignores a tap. Pause turns Lap into Reset, and Reset leaves one
 * full-width Start where it was: without this a Lap tap landing just after Pause would clear every lap, and a double
 * tap on Reset would start the stopwatch again. Shorter than a deliberate second tap, longer than a double tap.
 */
export const SWAP_GUARD_MS = 350;
const tooSoon = (s: Stopwatch, nowMs: number): boolean => s.swappedAt !== undefined && nowMs >= s.swappedAt && nowMs - s.swappedAt < SWAP_GUARD_MS;

/** One tap on the full-screen stopwatch's buttons: 'toggle' = Start / Pause / Resume, 'lap', 'reset'. */
export function stopwatchPress(s: Stopwatch, action: 'toggle' | 'lap' | 'reset', nowMs: number): Stopwatch {
  if (action === 'lap') return stopwatchLap(s, nowMs);
  const running = s.since !== null;
  if (action === 'reset') {
    // Reset is only offered while paused.
    if (running || tooSoon(s, nowMs)) return s;
    return { ...STOPWATCH_IDLE, swappedAt: nowMs };
  }
  if (running) return { ...stopwatchToggle(s, nowMs), swappedAt: nowMs };
  if (stopwatchMs(s, nowMs) === 0 && tooSoon(s, nowMs)) return s;
  return stopwatchToggle(s, nowMs);
}

/** The button left of the main one: Lap while it runs, Reset while paused with time on it, none before Start. */
export const stopwatchSideButton = (running: boolean, ms: number): { id: 'lap' | 'reset'; label: string } | null =>
  running ? { id: 'lap', label: 'Lap' } : ms > 0 ? { id: 'reset', label: 'Reset' } : null;

/**
 * Lap | Pause and Reset | Resume sit side by side as drawn, and stack (main button on top, full width) where two labels
 * no longer fit one row: at accessibility text sizes, and already from 1.2 on a screen narrower than today's iPhones.
 */
export const lapButtonsStacked = (fontScale: number, width: number): boolean => isLargeText(fontScale) || (width < 350 && fontScale > 1.2);

/**
 * The screen's stopwatch together with the workout it was used in. `owner` is the workout log's id: made on the phone
 * at Start (shared logs/start.ts, `makeId`), before anything is sent, and the same id for good: a workout started
 * without signal is uploaded under it, and Resume gives back the same log. So it never changes while a workout is open.
 */
export type HeldStopwatch = { owner: string | null; watch: Stopwatch };
export const STOPWATCH_HELD_IDLE: HeldStopwatch = { owner: null, watch: STOPWATCH_IDLE };

/**
 * The stopwatch of THIS workout. The logging screen can be reused for another workout (it is one screen per route); a
 * stopwatch left from the other one then counts as not started, so its time and laps never show under this workout.
 */
export const stopwatchOf = (held: HeldStopwatch, owner: string): Stopwatch => (held.owner === owner ? held.watch : STOPWATCH_IDLE);

/** A button tap on this workout's stopwatch. */
export function heldStopwatchPress(held: HeldStopwatch, owner: string, action: 'toggle' | 'lap' | 'reset', nowMs: number): HeldStopwatch {
  const before = stopwatchOf(held, owner);
  const after = stopwatchPress(before, action, nowMs);
  return after === before && held.owner === owner ? held : { owner, watch: after };
}
