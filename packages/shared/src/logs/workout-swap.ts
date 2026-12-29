// Swap today's workout (coach Luis's request, mockup approved 2026-11-29): the client does a past workout again, or
// builds their own, instead of today's planned workout, when their coach allows it. The planned workout stays on its
// day; the new log records which one it replaced (LogSwap). Pure functions, shared by the phone and the coach website.
import { diffDays, localDateOf } from '../dates/dates';
import { formatPlainDayMonthInYear, formatPlainWeekday } from '../dates/format';
import { isAmrap } from './amrap';
import type { LogBlockDoc, LogSwap, WorkoutLogDoc } from './schema';
import { emptyLog } from './start';

/** A finished workout of the client's, as the "Do a past workout" list reads it. */
export type PastWorkout = { logId: string; name: string; finishedAt: string };

/**
 * Whether the client can still log an exercise: the save refuses a log naming one that isn't a built-in or a custom
 * exercise of the client's current workspace (exercise_usable_in), and the phone treats that refusal as final.
 */
export type ExerciseUsable = (exerciseId: string) => boolean;
const ANY_EXERCISE: ExerciseUsable = () => true;

/** What the copy rule reads of a block (a WorkoutLogDoc's has it). */
type CopySource = {
  kind: LogBlockDoc['kind'];
  pickedExerciseId: string | null;
  amrap?: LogBlockDoc['amrap'];
  exercises: ReadonlyArray<{ id: string; exerciseId: string; sets: ReadonlyArray<{ completedAt: string | null }> }>;
};

/**
 * The past log's blocks as doing it again takes them (see swapLogFromPast), in the source's own shape and ids: only
 * the exercises the client did and can still use, a block with none left out, a pick-one group or a superset left
 * with one exercise as a straight block. An AMRAP done at all (any one tick: 0 rounds and some reps leave the other
 * exercises unticked) comes whole when every exercise of it can still be used; else it is no AMRAP (a part of it would
 * be a different one) and its done exercises come as plain sets.
 */
export function copiedBlocks<B extends CopySource>(blocks: readonly B[], usable: ExerciseUsable = ANY_EXERCISE): B[] {
  return blocks.flatMap((b) => {
    const ticked = (e: B['exercises'][number]) => e.sets.some((s) => s.completedAt !== null);
    const whole = isAmrap(b) && b.exercises.every((e) => usable(e.exerciseId)) && b.exercises.some(ticked);
    const done = whole
      ? b.exercises
      : b.exercises.filter((e) => usable(e.exerciseId) && ticked(e) && (b.kind !== 'choice' || e.id === b.pickedExerciseId));
    if (done.length === 0) return [];
    const kind = b.kind === 'superset' && done.length >= 2 ? 'superset' : 'straight';
    return [{ ...b, kind, pickedExerciseId: null, exercises: done, ...(b.amrap && !whole ? { amrap: null } : {}) }];
  });
}

/** True when a swap from `source` would have at least one exercise (else it can't be offered: nothing to log). */
export function canSwapFromPast(source: Pick<WorkoutLogDoc, 'blocks'>, usable: ExerciseUsable = ANY_EXERCISE): boolean {
  return copiedBlocks(source.blocks, usable).length > 0;
}

/**
 * The "Do a past workout" list without the workouts that have nothing left to log: every exercise of theirs is one the
 * client can no longer use (deleted since, or from an earlier coach's workspace). `exerciseIds` are the log's exercises.
 */
export function withUsableExercises<T extends { exerciseIds: readonly string[] }>(rows: readonly T[], usable: ExerciseUsable): T[] {
  return rows.filter((r) => r.exerciseIds.some(usable));
}

/** How many past workouts the swap sheet offers. */
export const PAST_WORKOUT_CHOICES = 20;

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The "Do a past workout" list: newest first, a workout done more than once shown once (its latest time), at most
 * `limit`. Names match whatever their spaces and case.
 */
export function pastWorkoutChoices(rows: readonly PastWorkout[], limit = PAST_WORKOUT_CHOICES): PastWorkout[] {
  const sorted = [...rows].sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt));
  const seen = new Set<string>();
  const out: PastWorkout[] = [];
  for (const r of sorted) {
    const key = nameKey(r.name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/** "Last done today" / "yesterday" / "Mon 23" within the week / "14 Nov" (with the year when it isn't this year). */
export function lastDoneLabel(finishedAt: string, now: string | Date, timeZone?: string): string {
  const day = localDateOf(finishedAt, timeZone);
  const today = localDateOf(now, timeZone);
  const ago = diffDays(day, today);
  if (ago <= 0) return 'Last done today';
  if (ago === 1) return 'Last done yesterday';
  if (ago < 7) return `Last done ${formatPlainWeekday(day)} ${Number(day.slice(8, 10))}`;
  return `Last done ${formatPlainDayMonthInYear(day, today)}`;
}

/**
 * A new log that does `source` (a past workout of the client's) again instead of the planned workout
 * `replacesWorkoutId`: the exercises the client actually did, with their set counts, set types and targets, but none
 * of the numbers logged then and nothing ticked. The client logs their own (with last time's numbers as a guide, as
 * for any workout). A pick-one group becomes the option they picked; a superset left with one exercise becomes a
 * straight block. Exercises the client can no longer use (`usable`) are left out, so the save never refuses the log.
 * Unplanned (workoutId null), with new ids everywhere. Revision 0, like every new log. Check canSwapFromPast first:
 * with nothing left it is an empty log. `replacesWorkoutId` null (a rest day: nothing planned to replace) repeats the
 * past workout as an ordinary unplanned log, with no swap recorded.
 */
export function swapLogFromPast(
  source: WorkoutLogDoc,
  replacesWorkoutId: string | null,
  makeId: () => string,
  nowIso: string,
  usable: ExerciseUsable = ANY_EXERCISE,
): WorkoutLogDoc {
  const sectionIds = new Map<string, string>();
  const blocks: LogBlockDoc[] = [];
  for (const b of copiedBlocks(source.blocks, usable)) {
    let sectionId: string | null = null;
    if (b.sectionId !== null) {
      sectionId = sectionIds.get(b.sectionId) ?? makeId();
      sectionIds.set(b.sectionId, sectionId);
    }
    blocks.push({
      id: makeId(),
      sectionId,
      pickedExerciseId: null,
      kind: b.kind,
      // An AMRAP comes along as a plan: its time and name; no rounds, clock or ticks.
      ...(b.amrap && isAmrap(b) ? { amrap: { seconds: b.amrap.seconds, name: b.amrap.name, rounds: null, state: null } } : {}),
      exercises: b.exercises.map((e) => ({
        id: makeId(),
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        trackingType: e.trackingType,
        plannedWorkoutExerciseId: null,
        swappedFromExerciseId: null,
        note: null,
        ...(e.eachSide !== undefined ? { eachSide: e.eachSide } : {}),
        ...(e.weightPerSide !== undefined ? { weightPerSide: e.weightPerSide } : {}),
        ...(e.tempo !== undefined ? { tempo: e.tempo } : {}),
        sets: e.sets.map((s) => ({
          id: makeId(),
          setType: s.setType,
          target: { ...s.target },
          actualReps: null,
          actualWeightKg: null,
          actualDurationS: null,
          actualDistanceM: null,
          completedAt: null,
        })),
        substituteId: null,
        substituteOptions: [],
      })),
    });
  }
  const sections = source.sections.flatMap((s) => {
    const id = sectionIds.get(s.id);
    return id ? [{ ...s, id }] : [];
  });
  const log = { ...emptyLog(source.name, makeId, nowIso), sections, blocks };
  return replacesWorkoutId === null ? log : { ...log, swap: { replacesWorkoutId, kind: 'past' } };
}

/** A blank log the client builds as they go ("Build my own") instead of the planned workout `replacesWorkoutId`. */
export function swapLogEmpty(name: string, replacesWorkoutId: string, makeId: () => string, nowIso: string): WorkoutLogDoc {
  return { ...emptyLog(name, makeId, nowIso), swap: { replacesWorkoutId, kind: 'own' } };
}

/**
 * How the coach sees a swapped log (Training tab, Activity): "Swapped Corrective for Monday Upper", or
 * "Built their own: Hotel gym" with "Lower Body A was planned". `plannedName` is null once the planned workout is gone.
 */
export function swapHeadline(
  doneName: string,
  swap: { kind: LogSwap['kind']; plannedName: string | null },
): { title: string; note: string | null } {
  if (swap.kind === 'own') {
    return { title: `Built their own: ${doneName}`, note: swap.plannedName ? `${swap.plannedName} was planned` : null };
  }
  return { title: swap.plannedName ? `Swapped ${swap.plannedName} for ${doneName}` : `Swapped in: ${doneName}`, note: null };
}

/**
 * Where a swap chosen ahead of time (not started yet) came from: one of the client's past workouts, another of their
 * coach's workouts, or an alternate the coach added to that program day (a library workout; 20261208950000).
 */
export type PlannedSwapKind = 'past' | 'coach' | 'alternate';

/** How the coach sees a swap the client chose but hasn't done (see plannedSwapNote). */
export type PlannedSwapNote = {
  /** The status chip: "Swapped · not done yet", or "Swapped · not done" once its day has passed. */
  chip: string;
  /** The direction, under the chip: "Client swapped to Upper B" (the planned workout is the card's title). */
  line: string;
  /** Both, for screen readers: "Swapped, not done yet: client swapped to Upper B". */
  spoken: string;
  /** Its day (`scheduledOn`, YYYY-MM-DD) has passed: a warning tint, never Missed. */
  past: boolean;
};

/**
 * How the coach sees a swap the client chose but hasn't done: a status chip ("Swapped · not done yet" while its day is
 * today or later, "Swapped · not done" once it has passed) and the direction ("Client swapped to Upper B").
 */
export function plannedSwapNote(chosenName: string, scheduledOn: string, today: string): PlannedSwapNote {
  const past = scheduledOn < today;
  const state = past ? 'not done' : 'not done yet';
  return { chip: `Swapped · ${state}`, line: `Client swapped to ${chosenName}`, spoken: `Swapped, ${state}: client swapped to ${chosenName}`, past };
}

/** How the coach sees a swapped planned workout, done or not (see swapStatusNote): `done` when the client did it. */
export type SwapStatusNote = PlannedSwapNote & { done: boolean };

/**
 * A swapped planned workout as the coach sees it on Home and the client's Overview, with the Training tab's words:
 * "Swapped · done" and "Client swapped to Upper B" (or "Client built their own: Hotel gym") once the client did the
 * workout chosen instead (`logId`), else plannedSwapNote's "Swapped · not done yet". Never Missed.
 */
export function swapStatusNote(swap: { name: string; logId: string | null; own?: boolean }, scheduledOn: string, today: string): SwapStatusNote {
  if (!swap.logId) return { ...plannedSwapNote(swap.name, scheduledOn, today), done: false };
  const line = swap.own ? `Client built their own: ${swap.name}` : `Client swapped to ${swap.name}`;
  return { chip: 'Swapped · done', line, spoken: `Swapped, done: ${line.charAt(0).toLowerCase()}${line.slice(1)}`, past: scheduledOn < today, done: true };
}
