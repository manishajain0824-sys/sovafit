// Swap today's workout (mockup approved 2026-11-29): when the Swap button and "+ Log a workout not on the plan" show,
// and which of today's planned workouts have been swapped. Pure (no React, storage or network), so it is unit tested.
import {
  logFromCoachPlan,
  swapLogEmpty,
  swapLogFromPast,
  type ExerciseUsable,
  type LogStatus,
  type LogSwap,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { LogSource, WorkoutStatus } from './active-log-logic';

/**
 * The Swap button beside a planned workout's name: only when the coach allows swapping, only for today's workout
 * (never a later or earlier day), and only while it is still open (not started, done or already swapped).
 */
export function swapButtonVisible(p: {
  allowSwap: boolean;
  scheduledOn: string;
  today: string;
  status: WorkoutStatus | null;
  swapped: boolean;
}): boolean {
  return p.allowSwap && p.scheduledOn === p.today && p.status === null && !p.swapped;
}

/**
 * "+ Log a workout not on the plan" (Workouts) and "Log a workout anyway" (Today's rest day): this build shows them only
 * when the coach allows swapping. Older builds keep showing them (the server never blocks them).
 */
export const logUnplannedVisible = (allowSwap: boolean): boolean => allowSwap;

/** A log done instead of a planned workout, as the phone knows it. */
export type SwapLog = { logId: string; name: string; kind: LogSwap['kind']; status: Exclude<LogStatus, 'discarded'> };

/** One of the client's swap logs as read from the server (workout_logs.replaces_workout_id is set). */
export type ServerSwapLog = { id: string; name: string; replacesWorkoutId: string; swapKind: LogSwap['kind']; status: LogStatus };

/**
 * Per planned workout id: the log done instead of it, from the server's logs, the finished ones still waiting to
 * upload, and the phone's own log (which wins: it may be newer). A discarded swap gives the planned workout back.
 */
export function swapsByWorkout(
  server: readonly ServerSwapLog[],
  local: WorkoutLogDoc | null,
  pending: readonly WorkoutLogDoc[] = [],
): Record<string, SwapLog> {
  const out: Record<string, SwapLog> = {};
  const put = (workoutId: string, logId: string, name: string, kind: LogSwap['kind'], status: LogStatus) => {
    if (status === 'discarded') {
      if (out[workoutId]?.logId === logId) delete out[workoutId];
      return;
    }
    out[workoutId] = { logId, name, kind, status };
  };
  for (const l of server) put(l.replacesWorkoutId, l.id, l.name, l.swapKind, l.status);
  for (const l of [...pending, ...(local ? [local] : [])]) {
    if (l.swap) put(l.swap.replacesWorkoutId, l.id, l.name, l.swap.kind, l.status);
  }
  return out;
}

/** The planned card's line once swapped: "Swapped for Monday Upper" or "You built your own: Hotel gym". */
export function swappedLine(swap: SwapLog): string {
  return swap.kind === 'own' ? `You built your own: ${swap.name}` : `Swapped for ${swap.name}`;
}

/** The sheet's line under its title. */
export function swapSheetIntro(plannedName: string): string {
  return `${plannedName} stays on today as “Swapped”, and your coach can see what you did instead.`;
}

/**
 * The sheet's title and line under it. With a planned workout it swaps that one; with none (null: a rest day's "Log a
 * workout anyway", or Workouts' "+ Log a workout not on the plan") the same choices log an extra workout and nothing is
 * marked "Swapped".
 */
export function swapSheetCopy(plannedName: string | null): { title: string; intro: string; back: string } {
  return plannedName === null
    ? { title: 'Log a workout', intro: 'Start one from your coach or repeat one you did. Your coach can see what you did.', back: 'Back to choices' }
    : { title: 'Swap today’s workout', intro: swapSheetIntro(plannedName), back: 'Back to swap choices' };
}

/**
 * What "Build my own" starts from, and its analytics variant: a blank log named `name`, instead of the planned workout
 * `replacesWorkoutId` (Swap), or with null an ordinary unplanned log (nothing replaced, nothing marked Swapped).
 */
export function blankStart(name: string, replacesWorkoutId: string | null): { source: LogSource; variant: 'empty' | 'swap_own' } {
  return replacesWorkoutId === null
    ? { source: name, variant: 'empty' }
    : { source: { build: (makeId, at) => swapLogEmpty(name, replacesWorkoutId, makeId, at) }, variant: 'swap_own' };
}

/** Same for "Do a past workout": `past` done again, instead of `replacesWorkoutId` (Swap) or, with null, as an extra. */
export function pastStart(
  past: WorkoutLogDoc,
  replacesWorkoutId: string | null,
  usable: ExerciseUsable,
): { source: LogSource; variant: 'repeat_past' | 'swap_past' } {
  return {
    source: { build: (makeId, at) => swapLogFromPast(past, replacesWorkoutId, makeId, at, usable) },
    variant: replacesWorkoutId === null ? 'repeat_past' : 'swap_past',
  };
}

/**
 * Same for "From your coach" / "Coach’s version": the coach's `plan` as written, done today, instead of `replacesWorkoutId`
 * (Swap) or, with null, as an extra.
 */
export function coachPlanStart(plan: WorkoutDoc, replacesWorkoutId: string | null): { source: LogSource; variant: 'coach_plan' | 'swap_coach_plan' } {
  return {
    source: { build: (makeId, at) => logFromCoachPlan(plan, replacesWorkoutId, makeId, at) },
    variant: replacesWorkoutId === null ? 'coach_plan' : 'swap_coach_plan',
  };
}

/** Reads the client_settings row (or its absence) as the switch: off unless the coach turned it on. */
export function allowSwapFrom(row: { allow_workout_swap?: unknown } | null): boolean {
  return row?.allow_workout_swap === true;
}

/** The saved copy of the switch, for reading without signal: true / false, or null when there is none (or it's junk). */
export function parseCachedAllowSwap(raw: string | null): boolean | null {
  return raw === 'true' ? true : raw === 'false' ? false : null;
}

/**
 * The save's exercise rule (exercise_usable_in), from the exercises the client can read: a built-in (no workspace) or a
 * custom exercise of the workspace they are a client of now. Anything else (deleted, or an earlier coach's) is not.
 */
export function usableFrom(rows: readonly { id: string; workspace_id: string | null }[], workspaceId: string): (id: string) => boolean {
  const ok = new Set(rows.filter((e) => e.workspace_id === null || e.workspace_id === workspaceId).map((e) => e.id));
  return (id) => ok.has(id);
}
