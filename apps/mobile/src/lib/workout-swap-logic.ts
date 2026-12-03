// Swap today's workout (mockup approved 2026-11-29): when the Swap button and "+ Log a workout not on the plan" show,
// and which of today's planned workouts have been swapped. Pure (no React, storage or network), so it is unit tested.
import {
  countExercises,
  logFromCoachPlan,
  logSetCount,
  swapLogEmpty,
  parseWorkoutDocLenient,
  parseWorkoutLogDocLenient,
  swapLogFromPast,
  type ExerciseUsable,
  type LogStatus,
  type LogSwap,
  type PlannedSwapKind,
  type SetRange,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { LogSource, WorkoutStatus } from './active-log-logic';
import { planTotals } from './workouts-plan';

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

/**
 * The sheet's line under its title. With swap-without-start on (#168), a pick only changes today's card and starts on
 * Start; with it off (every non-internal client for now, #169), a pick starts at once, so the line is the one from
 * before #168.
 */
export function swapSheetIntro(plannedName: string, withoutStart = true): string {
  return withoutStart
    ? `Pick a workout to do instead of ${plannedName}. It starts when you tap Start workout, and your coach can see the swap.`
    : `${plannedName} stays on today as “Swapped”, and your coach can see what you did instead.`;
}

/**
 * The sheet's title and line under it. With a planned workout it swaps that one; with none (null: a rest day's "Log a
 * workout anyway", or Workouts' "+ Log a workout not on the plan") the same choices log an extra workout and nothing is
 * marked "Swapped".
 */
export function swapSheetCopy(
  plannedName: string | null,
  withoutStart = true,
): { title: string; intro: string; back: string } {
  return plannedName === null
    ? { title: 'Log a workout', intro: 'Start one from your coach or repeat one you did. Your coach can see what you did.', back: 'Back to choices' }
    : { title: 'Swap today’s workout', intro: swapSheetIntro(plannedName, withoutStart), back: 'Back to swap choices' };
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

// Swap without starting it (spec 2026-12-02): the workout picked in the sheet is stored on the server (planned_swaps)
// and today's card shows it, with a short Undo.

/** How long Undo shows after a swap (head coach: 1.4 s). */
export const SWAP_UNDO_MS = 1400;
/** The same with a screen reader on: long enough to hear the announcement and reach the button. */
export const SWAP_UNDO_SCREEN_READER_MS = 14000;

export const undoWindowMs = (screenReader: boolean): number => (screenReader ? SWAP_UNDO_SCREEN_READER_MS : SWAP_UNDO_MS);

/** The workout chosen for a planned workout, not started yet: a past log ('past') or a coach workout ('coach'). */
export type PlannedSwap = { workoutId: string; sourceKind: PlannedSwapKind; sourceId: string; name: string };

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** A planned_swaps row (or set_planned_swap's answer) as a PlannedSwap; anything malformed is null. */
export function plannedSwapFromRow(row: unknown): PlannedSwap | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const kind = r.source_kind;
  if (!isText(r.workout_id) || !isText(r.source_id) || typeof r.name !== 'string') return null;
  if (kind !== 'past' && kind !== 'coach') return null;
  return { workoutId: r.workout_id, sourceKind: kind, sourceId: r.source_id, name: r.name };
}

/**
 * What a planned workout's card shows: its own log ('own': started or done), else a log done instead of it
 * ('swap-log', which always wins over a stored swap), else the workout chosen for it, only on its own day ('planned').
 */
export function cardSwapState(p: {
  status: WorkoutStatus | null;
  swapLog: SwapLog | null;
  planned: PlannedSwap | null;
  scheduledOn: string;
  today: string;
}): 'own' | 'swap-log' | 'planned' {
  if (p.status !== null) return 'own';
  if (p.swapLog !== null) return 'swap-log';
  return p.planned !== null && p.scheduledOn === p.today ? 'planned' : 'own';
}

/** What Undo does: put the swap that was there before back, or with none clear the stored swap. */
export function undoTarget(previous: PlannedSwap | null): { kind: 'clear' } | { kind: 'set'; swap: PlannedSwap } {
  return previous === null ? { kind: 'clear' } : { kind: 'set', swap: previous };
}

/** A pick in the sheet: the planned workout itself (going back to it) clears the stored swap; anything else stores it. */
export function swapPickAction(plannedId: string, pick: { kind: 'coach'; id: string } | { kind: 'past'; id: string }): 'clear' | 'set' {
  return pick.kind === 'coach' && pick.id === plannedId ? 'clear' : 'set';
}

/**
 * The coach workout the sheet leaves out: the planned one while nothing is chosen; once something is, the chosen coach
 * workout (none for a past one), so the original planned workout shows to go back to.
 */
export function pickerExcludeId(plannedId: string, current: PlannedSwap | null): string | null {
  if (current === null) return plannedId;
  return current.sourceKind === 'coach' ? current.sourceId : null;
}

/** What today's card shows for a chosen workout: its name, and its counts once its source is read (else null / []). */
export type SwapCardView = { name: string; exercises: number | null; sets: SetRange | null; exerciseIds: string[] };

/** The chosen workout as read: the coach's workout, or the past log with the exercises the client can still log. */
export type SwapSource = { kind: 'coach'; doc: WorkoutDoc } | { kind: 'past'; log: WorkoutLogDoc; usable: ExerciseUsable };

/**
 * The card for a chosen workout. A coach workout counts as its plan does (planTotals); a past one as it would start
 * (swapLogFromPast: exercises that can no longer be logged are dropped). Not read yet, or gone: the name only.
 */
export function swapCardView(swap: PlannedSwap, source: SwapSource | null): SwapCardView {
  if (source === null) return { name: swap.name, exercises: null, sets: null, exerciseIds: [] };
  if (source.kind === 'coach') {
    const t = planTotals(source.doc);
    return { name: swap.name, exercises: t.exercises, sets: t.sets, exerciseIds: source.doc.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)) };
  }
  // Ids and time are throwaway: only the shape is counted.
  let n = 0;
  const log = swapLogFromPast(source.log, null, () => `swap-card-${++n}`, source.log.finishedAt ?? source.log.startedAt, source.usable);
  return {
    name: swap.name,
    exercises: countExercises(log.blocks.map((b) => ({ kind: b.kind, exercises: b.exercises.length }))),
    sets: logSetCount(log).total,
    exerciseIds: log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)),
  };
}

/** The key of a chosen workout's source (one read, and one saved copy, per source): `coach:<id>` or `past:<id>`. */
export const swapSourceKey = (s: Pick<PlannedSwap, 'sourceKind' | 'sourceId'>): string => `${s.sourceKind}:${s.sourceId}`;

const exerciseIdsOf = (log: Pick<WorkoutLogDoc, 'blocks'>): string[] => log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId));

/**
 * A chosen workout's source as saved on the phone (JSON), so its card and Start work offline: a past log keeps the ids of
 * its exercises that could still be logged when read, instead of the check itself.
 */
export type StoredSwapSource =
  | { key: string; kind: 'coach'; doc: WorkoutDoc }
  | { key: string; kind: 'past'; log: WorkoutLogDoc; usableIds: string[] };

/** How many chosen workouts' sources the phone keeps (only those of planned swaps; a few days' worth). */
export const SWAP_SOURCE_CACHE_MAX = 8;

export function toStoredSwapSource(source: SwapSource): StoredSwapSource {
  if (source.kind === 'coach') return { key: swapSourceKey({ sourceKind: 'coach', sourceId: source.doc.id }), kind: 'coach', doc: source.doc };
  return {
    key: swapSourceKey({ sourceKind: 'past', sourceId: source.log.id }),
    kind: 'past',
    log: source.log,
    usableIds: [...new Set(exerciseIdsOf(source.log).filter((id) => source.usable(id)))],
  };
}

/** A saved source read back (re-checked, leniently as the phone's other copies: the doc or log must parse and the key must name it), or null when it is junk. */
export function fromStoredSwapSource(raw: unknown): { key: string; source: SwapSource } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string') return null;
  if (r.kind === 'coach') {
    const doc = parseWorkoutDocLenient(r.doc);
    if (!doc.success || r.key !== swapSourceKey({ sourceKind: 'coach', sourceId: doc.data.id })) return null;
    return { key: r.key, source: { kind: 'coach', doc: doc.data } };
  }
  if (r.kind === 'past') {
    const log = parseWorkoutLogDocLenient(r.log);
    if (!log.success || r.key !== swapSourceKey({ sourceKind: 'past', sourceId: log.data.id })) return null;
    if (!Array.isArray(r.usableIds) || !r.usableIds.every((id) => typeof id === 'string')) return null;
    const ok = new Set<string>(r.usableIds);
    return { key: r.key, source: { kind: 'past', log: log.data, usable: (id) => ok.has(id) } };
  }
  return null;
}

/**
 * The saved sources after `key` was read as `source` (null: gone, so removed): only those of planned swaps (`keep`)
 * stay, plus the one just read (its planned swap may not be in the phone's copy yet), newest last, at most a few.
 */
export function nextStoredSwapSources<T extends { key: string }>(
  stored: readonly T[],
  key: string,
  source: SwapSource | null,
  keep: ReadonlySet<string>,
  max: number = SWAP_SOURCE_CACHE_MAX,
): Array<T | { key: string; source: SwapSource }> {
  const kept: Array<T | { key: string; source: SwapSource }> = stored.filter((s) => s.key !== key && keep.has(s.key));
  if (source !== null) kept.push({ key, source });
  return kept.slice(-max);
}

/** Start on a swapped card: its source read ('start'), not read yet (read it first, not an error), or gone. */
export function swappedStartStep(source: SwapSource | null | undefined): 'start' | 'read' | 'gone' {
  if (source === undefined) return 'read';
  return source === null ? 'gone' : 'start';
}

/** The footer of a Preview opened from a swapped card (`swapFor`). */
export type SwapPreviewAction = { kind: 'continue'; logId: string } | { kind: 'summary'; logId: string } | { kind: 'start' } | { kind: 'none' };

/**
 * What a Preview opened from a swapped card offers, as today's card would (cardSwapState): the planned workout's own log,
 * else its swap log (Continue, or View summary once done), else Start only while this workout (`sourceId`, a coach
 * workout) is still the one chosen; otherwise nothing (the swap was undone or changed elsewhere), so no second swap log.
 */
export function swapPreviewAction(p: {
  ownStatus: WorkoutStatus | null;
  swapLog: SwapLog | null;
  planned: PlannedSwap | null;
  sourceId: string;
}): SwapPreviewAction {
  if (p.ownStatus) return p.ownStatus.kind === 'done' ? { kind: 'summary', logId: p.ownStatus.logId } : { kind: 'continue', logId: p.ownStatus.logId };
  if (p.swapLog) return p.swapLog.status === 'completed' ? { kind: 'summary', logId: p.swapLog.logId } : { kind: 'continue', logId: p.swapLog.logId };
  return p.planned?.sourceKind === 'coach' && p.planned.sourceId === p.sourceId ? { kind: 'start' } : { kind: 'none' };
}
