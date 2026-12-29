// AMRAP phone screens: the small pure rules the screen draws from (AMRAP plan section 5; PR 5). The clock, the rounds,
// the guard and every total are @caltracker/shared's (amrapClock, tapRound, setRoundReps ...) and use-amrap's; nothing
// of that is worked out again here. This file only decides what a touch, a countdown second or a column means.
import { AMRAP_MAX_ROUND_REPS, amrapSetDone, isAmrap, roundsText, type AmrapPhase, type WorkoutLogDoc } from '@caltracker/shared';

/** A press that moved more than this (px) between finger down and up is a drag, not a round. */
export const PRESS_SLOP = 10;
/** Pressed this long (ms) is a long press: it counts nothing. */
export const LONG_PRESS_MS = 1000;
export const COUNTDOWN_FROM = 3;
export const COUNTDOWN_STEP_MS = 1000;
/** Skip ignores touches for its first 0.5 s, so a double tap on Done cannot skip. */
export const SKIP_DEAD_MS = 500;
/** Reps per exercise in one round (Edit reps). */
export const MIN_ROUND_REPS = 1;

/** "12:18" from milliseconds; `up` rounds a partial second up (time left), else down (time passed). */
export function clockText(ms: number, up: 'up' | 'down' = 'down'): string {
  const s = Math.max(0, up === 'up' ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Point = { x: number; y: number } | null;

/** Finger up counts a round when it stayed within 10 px and was not a long press. No positions (VoiceOver): counts. */
export function pressCounts(down: Point, up: Point, long: boolean): boolean {
  if (long) return false;
  if (!down || !up) return true;
  return Math.abs(up.x - down.x) <= PRESS_SLOP && Math.abs(up.y - down.y) <= PRESS_SLOP;
}

/** The one big Pressable takes a round only while the clock runs and nothing else (countdown, sheet, question) is open. */
export function touchAreaLive(s: { phase: AmrapPhase; countdown: boolean; sheet: boolean; ask: boolean }): boolean {
  return s.phase === 'running' && !s.countdown && !s.sheet && !s.ask;
}

/** The number on the countdown screen after `elapsedMs`: 3, 2, 1, then 0 = over. */
export function countdownNumber(elapsedMs: number): number {
  return Math.max(0, COUNTDOWN_FROM - Math.floor(elapsedMs / COUNTDOWN_STEP_MS));
}

/** How full the ring still is, 1 down to 0. */
export function countdownLeft(elapsedMs: number): number {
  return Math.min(1, Math.max(0, 1 - elapsedMs / (COUNTDOWN_FROM * COUNTDOWN_STEP_MS)));
}

export const skipLive = (sinceShownMs: number): boolean => sinceShownMs >= SKIP_DEAD_MS;

/** One column up to 4 exercises; 5 or more split in half (the extra one goes left); one column at the largest text. */
export function splitColumns<T>(items: readonly T[], largestText = false): T[][] {
  if (largestText || items.length <= 4) return [[...items]];
  const left = Math.ceil(items.length / 2);
  return [items.slice(0, left), items.slice(left)];
}

/** One exercise's reps up or down, 1 to 100; the others stay. */
export function stepReps(reps: readonly number[], index: number, step: 1 | -1): number[] {
  return reps.map((r, i) => (i === index ? Math.min(AMRAP_MAX_ROUND_REPS, Math.max(MIN_ROUND_REPS, r + step)) : r));
}

/** "3 Pull-ups · 10 Push-ups · 15 Air squats". */
export const repsLine = (reps: readonly number[], names: readonly string[]): string => reps.map((r, i) => `${r} ${names[i] ?? ''}`.trim()).join(' · ');

export type RoundTimeRow = { label: string; time: string; spoken: string; green: boolean };

/** The Round times rows: newest first, at most `limit`; a round without a time shows "–" (spoken "no time"). */
export function roundTimeRows(times: ReadonlyArray<{ round: number; seconds: number | null }>, limit: number, greenRound: number | null = null): RoundTimeRow[] {
  return [...times]
    .reverse()
    .slice(0, limit)
    .map((t) => {
      const label = `Round ${t.round}`;
      const green = greenRound !== null && t.round === greenRound;
      if (t.seconds === null) return { label, time: '–', spoken: `${label}, no time`, green };
      const time = clockText(t.seconds * 1000);
      return { label, time, spoken: `${label}, ${time}`, green };
    });
}

/** The AMRAP window covers a step while its block is an AMRAP not yet saved, in a workout in progress, and the page is not read only. */
export function amrapPageOpen(log: Pick<WorkoutLogDoc, 'status' | 'blocks'>, blockIndex: number, readOnly: boolean, skipped: readonly string[] = []): boolean {
  const block = log.blocks[blockIndex];
  if (readOnly || log.status !== 'in_progress' || !block || !isAmrap(block) || skipped.includes(block.id)) return false;
  return (block.amrap?.state?.savedAt ?? null) === null;
}

/** An AMRAP's set rows are read only: its sets refuse every tick and edit outside the AMRAP screens (skipped or saved). */
export function stepRowsReadOnly(log: Pick<WorkoutLogDoc, 'blocks'>, blockIndex: number, readOnly: boolean): boolean {
  const block = log.blocks[blockIndex];
  return readOnly || (!!block && isAmrap(block));
}

/**
 * A skipped AMRAP's own page (drawing 29 Dec, A): no score, nothing counted, and either skipped here or in a workout no
 * longer in progress. A scored one keeps its read-only rows.
 */
export function amrapSkippedView(log: Pick<WorkoutLogDoc, 'status' | 'blocks'>, blockIndex: number, skipped: readonly string[]): boolean {
  const block = log.blocks[blockIndex];
  if (!block || !isAmrap(block) || amrapSetDone(block) || (block.amrap?.state?.savedAt ?? null) !== null) return false;
  return log.status !== 'in_progress' || skipped.includes(block.id);
}

/** Whether a logged exercise belongs to an AMRAP (its History offers no numbers to fill). */
export function inAmrapBlock(log: Pick<WorkoutLogDoc, 'blocks'>, logExerciseId: string): boolean {
  return log.blocks.some((b) => isAmrap(b) && b.exercises.some((e) => e.id === logExerciseId));
}

/** Time is up ignores Save score and Edit reps for 2 s (the plan's dead time), decided at the press. */
export const TIME_UP_DEAD_MS = 2000;
/** After a sheet closes or Keep going is tapped, the spot under the finger ignores taps for 0.5 s. */
export const SHEET_CLOSE_DEAD_MS = 500;

/** True when a press now must be ignored: the "Time is up" window has not been shown for 2 s yet (`since` null = not yet stamped). */
export function timeUpDead(since: number | null, now: number): boolean {
  return since === null || now - since < TIME_UP_DEAD_MS;
}

/** True when `now` is within `ms` of `at` (null = it never happened). */
export function deadAfter(at: number | null, now: number, ms: number): boolean {
  return at !== null && now - at < ms;
}

/** The client moves on only when the stored log really says this AMRAP is saved. */
export function savedOk(log: unknown, blockId: string): boolean {
  const blocks = (log as { blocks?: Array<{ id?: string; amrap?: { state?: { savedAt?: number | null } | null } | null }> } | null)?.blocks;
  const block = blocks?.find((b) => b.id === blockId);
  return (block?.amrap?.state?.savedAt ?? null) !== null;
}

/** A tap counted a new round only if the round count went above what was last announced (haptic, tick, voice once). */
export function newRoundSeen(announced: number, now: number): boolean {
  return now > announced;
}

/** The content scrolls only when it is taller than the measured space (0 = not measured yet). */
export function needsScroll(contentH: number, spaceH: number): boolean {
  return spaceH > 0 && contentH > spaceH;
}

/** The countdown stops only in the background: Control Center and Notification Center make the app inactive. */
export function dropsCountdown(appState: string): boolean {
  return appState === 'background';
}

/** The ring's fill (1 = full) from the milliseconds left in a 3 s countdown; with Reduce Motion it steps once a second. */
export function ringFraction(leftMs: number, reduceMotion: boolean): number {
  const total = COUNTDOWN_FROM * COUNTDOWN_STEP_MS;
  const ms = reduceMotion ? Math.ceil(leftMs / COUNTDOWN_STEP_MS) * COUNTDOWN_STEP_MS : leftMs;
  return Math.max(0, Math.min(1, ms / total));
}

/** "Skip this AMRAP" (drawing-v17): before the start, or at time up with 0 rounds; never while the clock runs or is paused. */
export function skipLinkShown(phase: AmrapPhase, rounds: number, canSave: boolean): boolean {
  return phase === 'before' || (phase === 'ended' && rounds === 0 && !canSave);
}

/** Under "End this AMRAP?". */
export function endAskSub(rounds: number): string {
  return `Your ${roundsText(rounds)} so far ${rounds === 1 ? 'becomes' : 'become'} your score.`;
}

/** The line under the 0-rounds score (drawing-v17 frame 3). */
export const SKIP_NOTE = 'No rounds yet. Tap Edit reps to add them, or skip.';
