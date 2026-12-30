import type { ExercisePick } from '../workouts/doc-ops';
import { weightIsEach } from '../workouts/weight-basis';
import { targetFieldsFor } from '../workouts/targets';
import { startingRows } from '../workouts/cardio';
import { MAX_LOG_BLOCKS, type LogBlockDoc, type LogExerciseDoc, type LogSetDoc, type LogSetTarget, type LogSwapSnapshot, type WorkoutLogDoc } from './schema';
import type { SetValues } from './prefill';
import { clearedBySwap, dropsAcrossKind, isAssistedName, undoneWeight, weightReadsEach, swapMarks, swappedWeight, swapSnapshot, swapUnmarked, emptiedWeight, tickMarks, withTypedKind, type SwappedWeight } from './swap-weight';
import { stepSetValue, type StepField } from './steppers';
import { blockRoundCount, isChoiceLocked, isUnpickedSet, supersetRoundSets } from './flow';
import { MAX_SUPERSET_EXERCISES } from '../workouts/superset-marks';
import { canReopen } from './summary';
import type { UnitsLike } from '../units/units';
import { LOG_NOTES_MAX } from './finish-note';
import { isAmrap, stopAmrapClocks } from './amrap';

// An AMRAP is changed only through amrap.ts (its rounds, totals and ticks move together): no set, tick, superset or
// swap change here touches one (AMRAP plan section 3). Refused changes give the same object back.
const inAmrapSet = (log: Pick<WorkoutLogDoc, 'blocks'>, setId: string): boolean =>
  log.blocks.some((b) => isAmrap(b) && b.exercises.some((e) => e.sets.some((s) => s.id === setId)));
const inAmrapExercise = (log: Pick<WorkoutLogDoc, 'blocks'>, logExerciseId: string): boolean =>
  log.blocks.some((b) => isAmrap(b) && b.exercises.some((e) => e.id === logExerciseId));

const DEFAULT_SETS = 3;
/** The most sets one exercise of a log holds (the server refuses more). */
export const MAX_LOG_SETS = 30;
const MAX_SETS = MAX_LOG_SETS;

export type ActualPatch = Partial<
  Pick<LogSetDoc, 'actualReps' | 'actualWeightKg' | 'actualDurationS' | 'actualDistanceM' | 'actualInclinePct' | 'actualLevel'>
>;

const emptyTarget = (restSeconds: number | null): LogSetTarget => ({
  repsMin: null,
  repsMax: null,
  weightKg: null,
  durationS: null,
  distanceM: null,
  toFailure: false,
  restSeconds,
});

const touch = (log: WorkoutLogDoc, blocks: LogBlockDoc[], nowIso: string): WorkoutLogDoc => ({
  ...log,
  blocks,
  lastActivityAt: nowIso,
  revision: log.revision + 1,
});

/** Maps one exercise by id. Unknown id, or a mapper that returns the same object (a refused edit), leaves the doc untouched. */
function mapExercise(
  log: WorkoutLogDoc,
  logExerciseId: string,
  fn: (ex: LogExerciseDoc) => LogExerciseDoc,
  nowIso: string,
): WorkoutLogDoc {
  let changed = false;
  const blocks = log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => {
      if (e.id !== logExerciseId) return e;
      const next = fn(e);
      if (next !== e) changed = true;
      return next;
    }),
  }));
  return changed ? touch(log, blocks, nowIso) : log;
}

function mapSet(
  log: WorkoutLogDoc,
  setId: string,
  fn: (s: LogSetDoc) => LogSetDoc,
): { log: WorkoutLogDoc; found: boolean } {
  let found = false;
  const blocks = log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => {
        if (s.id !== setId) return s;
        found = true;
        return fn(s);
      }),
    })),
  }));
  return { log: { ...log, blocks }, found };
}

export function completeSet(log: WorkoutLogDoc, setId: string, nowIso: string): WorkoutLogDoc {
  if (isUnpickedSet(log, setId) || inAmrapSet(log, setId)) return log;
  const r = mapSet(log, setId, (s) => ({ ...s, completedAt: nowIso }));
  return r.found ? { ...r.log, lastActivityAt: nowIso, revision: log.revision + 1 } : log;
}

/** Fills only the actuals that are null from `values`, then completes the set. Same object back if the set is unknown or already completed. Bumps revision and lastActivityAt like completeSet. */
export function completeSetWith(
  log: WorkoutLogDoc,
  setId: string,
  values: SetValues,
  nowIso: string,
): WorkoutLogDoc {
  if (isUnpickedSet(log, setId) || inAmrapSet(log, setId)) return log;
  let skip = false;
  const r = mapSet(log, setId, (s) => {
    if (s.completedAt !== null) {
      skip = true;
      return s;
    }
    return {
      ...s,
      actualReps: s.actualReps ?? values.reps,
      actualWeightKg: s.actualWeightKg ?? values.weightKg,
      actualDurationS: s.actualDurationS ?? values.durationS,
      actualDistanceM: s.actualDistanceM ?? values.distanceM,
      ...(values.inclinePct !== undefined ? { actualInclinePct: s.actualInclinePct ?? values.inclinePct } : {}),
      ...(values.level !== undefined ? { actualLevel: s.actualLevel ?? values.level } : {}),
      completedAt: nowIso,
    };
  });
  return r.found && !skip ? { ...r.log, lastActivityAt: nowIso, revision: log.revision + 1 } : log;
}

export function uncompleteSet(log: WorkoutLogDoc, setId: string, nowIso: string): WorkoutLogDoc {
  if (inAmrapSet(log, setId)) return log;
  const r = mapSet(log, setId, (s) => ({ ...s, completedAt: null }));
  return r.found ? { ...r.log, lastActivityAt: nowIso, revision: log.revision + 1 } : log;
}

/** Typing into a field is not "activity" for the idle timers, so only the revision moves. */
export function updateActual(log: WorkoutLogDoc, setId: string, patch: ActualPatch): WorkoutLogDoc {
  if (isUnpickedSet(log, setId) || inAmrapSet(log, setId)) return log;
  const r = mapSet(log, setId, (s) => ({ ...s, ...patch }));
  if (!r.found) return log;
  const typed = patch.actualWeightKg !== undefined && patch.actualWeightKg !== null;
  const emptied = patch.actualWeightKg === null;
  // A weight typed on a set that was ticked before a swap is entered on the exercise it is on NOW: the saved kind (help or
  // load) follows it. Which exercise the set was ticked on (for bests) stays.
  // Typed: the kind follows (withTypedKind). Emptied on a ticked set: the original's own number must not come back
  // into it after Undo or a swap back, so the snapshot forgets it (emptiedWeight).
  const blocks = !typed && !emptied ? r.log.blocks : r.log.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => (!e.sets.some((x) => x.id === setId) ? e : typed ? withTypedKind(e, setId) : emptiedWeight(e, setId))) }));
  return { ...r.log, blocks, revision: log.revision + 1 };
}

const ACTUAL_KEY: Record<StepField, keyof ActualPatch> = {
  weight: 'actualWeightKg',
  reps: 'actualReps',
  duration: 'actualDurationS',
  distance: 'actualDistanceM',
  incline: 'actualInclinePct',
  level: 'actualLevel',
};

/**
 * One − or + press on a set's number, worked out from the value stored at the time the edit runs (or `shown`, the
 * pre-filled number on screen, when nothing is stored yet). Run inside the queued edit, so fast presses all count.
 * Returns the same doc when the press changes nothing or the set is gone.
 */
export function stepActual(
  log: WorkoutLogDoc,
  setId: string,
  field: StepField,
  direction: 1 | -1,
  units: UnitsLike,
  shown: number | null,
): WorkoutLogDoc {
  if (isUnpickedSet(log, setId) || inAmrapSet(log, setId)) return log;
  const key = ACTUAL_KEY[field];
  const set = log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets)).find((s) => s.id === setId);
  if (!set) return log;
  const from = set[key] ?? shown ?? null;
  const next = stepSetValue(field, from, direction, units);
  if (next === set[key]) return log;
  return updateActual(log, setId, { [key]: next });
}

/** The set a drop hangs from: the set itself, or for a drop the nearest warm-up / working set above it. */
export function dropParentId(ex: LogExerciseDoc, setIndex: number): string | null {
  let i = setIndex;
  while (i > 0 && ex.sets[i]?.setType === 'drop') i -= 1;
  return ex.sets[i]?.id ?? null;
}

export function addLogSet(
  log: WorkoutLogDoc,
  logExerciseId: string,
  makeId: () => string,
  nowIso: string,
  /** The exercise's `substituteId` when the tap was made: if it has been switched since, the set is not added (a retry after a lost reply). */
  expectSubstituteId?: string | null,
): WorkoutLogDoc {
  if (inAmrapExercise(log, logExerciseId)) return log;
  return mapExercise(
    log,
    logExerciseId,
    (ex) => {
      if (expectSubstituteId !== undefined && ex.substituteId !== expectSubstituteId) return ex;
      if (ex.sets.length >= MAX_SETS) return ex;
      const id = makeId();
      // The same edit applied again (a save retried after a lost reply) adds nothing.
      if (ex.sets.some((s) => s.id === id)) return ex;
      const last = [...ex.sets].reverse().find((s) => s.setType !== 'drop');
      const fresh: LogSetDoc = {
        id,
        setType: 'normal',
        // Reps, weight and rest are copied; a set ADDED after a set to failure is a normal set (owner, 22 Dec: "Set 4").
        target: last ? { ...last.target, toFailure: false } : emptyTarget(null),
        actualReps: null,
        actualWeightKg: null,
        actualDurationS: null,
        actualDistanceM: null,
        completedAt: null,
      };
      return { ...ex, sets: [...ex.sets, fresh] };
    },
    nowIso,
  );
}

export function addLogDrop(
  log: WorkoutLogDoc,
  logExerciseId: string,
  parentSetId: string,
  makeId: () => string,
  nowIso: string,
): WorkoutLogDoc {
  if (inAmrapExercise(log, logExerciseId)) return log;
  return mapExercise(
    log,
    logExerciseId,
    (ex) => {
      const parentIdx = ex.sets.findIndex((s) => s.id === parentSetId);
      if (parentIdx < 0 || ex.sets[parentIdx]!.setType === 'drop' || ex.sets.length >= MAX_SETS) return ex;
      const id = makeId();
      if (ex.sets.some((s) => s.id === id)) return ex;
      let at = parentIdx + 1;
      while (at < ex.sets.length && ex.sets[at]!.setType === 'drop') at += 1;
      const drop: LogSetDoc = {
        id,
        setType: 'drop',
        target: emptyTarget(0),
        actualReps: null,
        actualWeightKg: null,
        actualDurationS: null,
        actualDistanceM: null,
        completedAt: null,
      };
      return { ...ex, sets: [...ex.sets.slice(0, at), drop, ...ex.sets.slice(at)] };
    },
    nowIso,
  );
}

export function removeLogSet(
  log: WorkoutLogDoc,
  logExerciseId: string,
  setId: string,
  nowIso: string,
): WorkoutLogDoc {
  if (inAmrapExercise(log, logExerciseId)) return log;
  return mapExercise(
    log,
    logExerciseId,
    (ex) => {
      const idx = ex.sets.findIndex((s) => s.id === setId);
      if (idx < 0) return ex;
      const target = ex.sets[idx]!;
      if (target.setType !== 'drop' && ex.sets.filter((s) => s.setType !== 'drop').length <= 1) return ex;
      let end = idx + 1;
      if (target.setType !== 'drop') while (end < ex.sets.length && ex.sets[end]!.setType === 'drop') end += 1;
      return { ...ex, sets: [...ex.sets.slice(0, idx), ...ex.sets.slice(end)] };
    },
    nowIso,
  );
}

/**
 * The exercise's free swap that Undo can take back, or null. A snapshot naming the exercise being done is stale (an older
 * phone build, which doesn't know the snapshot, swapped back to the original): that is no swap.
 */
export function activeSwap(ex: Pick<LogExerciseDoc, 'exerciseId' | 'swappedFrom'>): LogSwapSnapshot | null {
  const snap = ex.swappedFrom ?? null;
  return snap && snap.exerciseId !== ex.exerciseId ? snap : null;
}

/** Which numbers an exercise of this tracking type uses. */
function usedFields(trackingType: LogExerciseDoc['trackingType']) {
  const keep = targetFieldsFor(trackingType);
  return {
    reps: keep.includes('reps'),
    weight: keep.includes('weight'),
    duration: keep.includes('duration'),
    distance: keep.includes('distance'),
    incline: keep.includes('incline'),
    level: keep.includes('level'),
  };
}

/**
 * Swaps the exercise for any library exercise (the client's own choice, not a coach-added substitute). Keeps
 * swappedFromExerciseId pointing at the planned exercise and drops the coach's substitutes for this exercise. Allowed
 * before and after ticks: ticked sets stay ticked with their numbers, and numbers (and targets) the new exercise doesn't
 * use are cleared, the planned weight always (it was the planned exercise's). The exercise as it was before its first swap is kept in `swappedFrom`, for Undo; swapping back to
 * that exercise is an Undo (undoSwapLogExercise), so its targets and numbers come back too. Picking the exercise it
 * already is changes nothing (same object back).
 */
export function swapLogExercise(
  log: WorkoutLogDoc,
  logExerciseId: string,
  ex: ExercisePick,
  nowIso: string,
): WorkoutLogDoc {
  if (inAmrapExercise(log, logExerciseId)) return log;
  const current = log.blocks.flatMap((b) => b.exercises).find((e) => e.id === logExerciseId);
  // Already that exercise (a swap back applied again after a lost reply, or made in two tabs): swapping it for itself
  // would only throw away the coach's options, Each side and Tempo.
  if (current?.exerciseId === ex.id) return log;
  if (current && activeSwap(current)?.exerciseId === ex.id) return undoSwap(log, logExerciseId, nowIso, true);
  const used = usedFields(ex.trackingType);
  const { reps, weight, duration, distance, incline, level } = used;
  const perSide = weightIsEach(ex.equipment, ex.name);
  const toEach = weightReadsEach({ trackingType: ex.trackingType, weightPerSide: perSide });
  return mapExercise(
    log,
    logExerciseId,
    (old) => {
      // The weight changes meaning (total <-> each): typed-but-unticked kg are cleared (a number meant for the
      // other exercise must never be read as this one's), unless it is the original's own number coming back; a done set
      // keeps the load it counted, a bodyweight set's added weight (push-ups +25 kg) too. The rule is swappedWeight's
      // (swap-weight.ts).
      const first = activeSwap(old);
      const oldWeighs = usedFields(old.trackingType).weight;
      const meaningChanged = weight && weightReadsEach(old) !== toEach;
      const weigh = swappedWeight(old, first, toEach);
      // Two reps-only exercises both take the body's added weight (push-ups +25): it stays, as typed.
      const addedKept = old.trackingType === 'reps' && ex.trackingType === 'reps';
      const drops = dropsAcrossKind(old, first, isAssistedName(ex.name), false);
      const weights = new Map(
        old.sets.map((s): [string, SwappedWeight] => {
          if (drops(s)) return [s.id, { kg: null, converted: false, restored: false }];
          const w = (weight || addedKept) && (oldWeighs || s.actualWeightKg !== null) ? weigh(s) : { kg: null, converted: false, restored: false };
          return [s.id, meaningChanged && s.completedAt === null && !w.restored ? { ...w, kg: null } : w];
        }),
      );
      const swapped = old.sets.map((s) => ({
        ...s,
        target: {
          ...s.target,
          repsMin: reps ? s.target.repsMin : null,
          repsMax: reps ? s.target.repsMax : null,
          // The coach typed it for the planned exercise: never this one's, whatever the weight means. The snapshot keeps it.
          weightKg: null,
          durationS: duration ? s.target.durationS : null,
          distanceM: distance ? s.target.distanceM : null,
          // Incline is optional on the doc: cleared where it is present and the new exercise has none.
          ...(s.target.inclinePct !== undefined ? { inclinePct: incline ? s.target.inclinePct : null } : {}),
          ...(s.target.level !== undefined ? { level: level ? s.target.level : null } : {}),
        },
        actualReps: reps ? s.actualReps : null,
        actualWeightKg: weights.get(s.id)!.kg,
        actualDurationS: duration ? s.actualDurationS : null,
        actualDistanceM: distance ? s.actualDistanceM : null,
        ...(s.actualInclinePct !== undefined ? { actualInclinePct: incline ? s.actualInclinePct : null } : {}),
        ...(s.actualLevel !== undefined ? { actualLevel: level ? s.actualLevel : null } : {}),
      }));
      const original = first ?? swapSnapshot(old);
      const rest = { ...original };
      delete rest.done;
      const cleared = clearedBySwap(original, used);
      if (old.sets.some((s) => s.actualWeightKg !== null && drops(s)) && !cleared.includes('weight')) cleared.push('weight');
      const snapshot = cleared.length > 0 ? { ...rest, cleared } : rest;
      // An unmarked swap (older build) between two exercises of one meaning stays unmarked: a kept original is still there
      // to be told apart later. Otherwise every number is settled now, and the marks (even none) say so.
      const unmarked = first !== null && weight && oldWeighs && !meaningChanged && swapUnmarked(first, old);
      const marks = swapMarks(swapped, (s) => weights.get(s.id)!.converted, tickMarks(old, ex.id, false, isAssistedName(ex.name)));
      return {
      ...old,
      swappedFromExerciseId: old.swappedFromExerciseId ?? old.exerciseId,
      // A stale snapshot (an older phone swapped back) is no swap: take a fresh one of the exercise as it is now.
      swappedFrom: unmarked ? snapshot : { ...snapshot, done: marks },
      exerciseId: ex.id,
      exerciseName: ex.name,
      trackingType: ex.trackingType,
      // A free swap takes the exercise off the plan, so the coach's substitutes, Each side and Tempo no longer apply.
      eachSide: false,
      weightPerSide: perSide,
      tempo: null,
      substituteId: null,
      substituteOptions: [],
      sets: swapped,
      };
    },
    nowIso,
  );
}

/**
 * Undo of a free swap: the exercise goes back to what it was before its first swap (`swappedFrom`): its exercise,
 * tracking type, Each side / Weight per side / Tempo, the coach's substitutes and each set's target. Allowed while sets
 * are ticked, before or after the swap: ticks stay as they are now, and so do the numbers of the fields the swapped-in
 * exercise uses (typed since, or cleared on purpose); a number the swap itself cleared (a field the swapped-in exercise
 * doesn't use) comes back. Numbers the original exercise doesn't use are cleared, as a swap does. Sets added since
 * the swap keep their place and take the original's last working-set target; sets removed since stay removed.
 * Refused (same object back) when the exercise has no active swap (activeSwap: not swapped, swapped on an older phone
 * build, or swapped back to the original there).
 *
 * Undo says the swap was a mistake, so every tick then counts for the original. Swapping back by the picker is a swap:
 * sets ticked on the other exercise keep saying so (swappedFrom.done), and never count for the original's bests.
 */
export function undoSwapLogExercise(log: WorkoutLogDoc, logExerciseId: string, nowIso: string): WorkoutLogDoc {
  return undoSwap(log, logExerciseId, nowIso, false);
}

function undoSwap(log: WorkoutLogDoc, logExerciseId: string, nowIso: string, keepTicks: boolean): WorkoutLogDoc {
  return mapExercise(
    log,
    logExerciseId,
    (cur) => {
      const snap = activeSwap(cur);
      if (!snap) return cur;
      const { reps, weight, duration, distance, incline, level } = usedFields(snap.trackingType);
      // What the swapped-in exercise uses: those numbers stay. The others come back, and so does one that is empty
      // because an exercise in between didn't use it.
      const now = usedFields(cur.trackingType);
      const kept = (k: keyof typeof now, v: number | null | undefined, was: number | null | undefined): number | null =>
        now[k] && ((v ?? null) !== null || !snap.cleared?.includes(k)) ? (v ?? null) : (was ?? null);
      const before = new Map(snap.sets.map((s) => [s.id, s]));
      const weigh = undoneWeight(cur, snap);
      const drops = dropsAcrossKind(cur, snap, isAssistedName(snap.exerciseName), true);
      const weights = new Map(
        cur.sets.map((s): [string, SwappedWeight] => {
          const was = before.get(s.id);
          // A number typed on the other kind (help <-> load) goes; the original's own comes back, or the box is empty.
          // A set ticked with help (or load) of the other kind comes back empty: never a number nobody took there.
          if (drops(s)) return [s.id, s.completedAt === null ? { kg: was?.actualWeightKg ?? null, converted: was?.converted === true, restored: true } : { kg: null, converted: false, restored: true }];
          // Back to an exercise that measures no weight: only a set that had added weight gets one.
          return [s.id, weight || (was?.actualWeightKg ?? null) !== null ? weigh(s) : { kg: was?.actualWeightKg ?? null, converted: false, restored: true }];
        }),
      );
      const lastTarget = [...snap.sets].reverse().find((s) => s.setType !== 'drop')?.target ?? null;
      const sets = cur.sets.map((s) => {
        const was = before.get(s.id);
        const target = was ? { ...was.target } : s.setType !== 'drop' && lastTarget ? { ...lastTarget, toFailure: false } : s.target;
        return {
          ...s,
          target: {
            ...target,
            repsMin: reps ? target.repsMin : null,
            repsMax: reps ? target.repsMax : null,
            weightKg: weight ? target.weightKg : null,
            durationS: duration ? target.durationS : null,
            distanceM: distance ? target.distanceM : null,
            ...(target.inclinePct !== undefined ? { inclinePct: incline ? target.inclinePct : null } : {}),
            ...(target.level !== undefined ? { level: level ? target.level : null } : {}),
          },
          actualReps: reps ? kept('reps', s.actualReps, was?.actualReps) : null,
          actualWeightKg: weights.get(s.id)!.kg,
          actualDurationS: duration ? kept('duration', s.actualDurationS, was?.actualDurationS) : null,
          actualDistanceM: distance ? kept('distance', s.actualDistanceM, was?.actualDistanceM) : null,
          ...(s.actualInclinePct !== undefined || was?.actualInclinePct !== undefined
            ? { actualInclinePct: incline ? kept('incline', s.actualInclinePct, was?.actualInclinePct) : null }
            : {}),
          ...(s.actualLevel !== undefined || was?.actualLevel !== undefined
            ? { actualLevel: level ? kept('level', s.actualLevel, was?.actualLevel) : null }
            : {}),
        };
      });
      const restored: LogExerciseDoc = {
        id: cur.id,
        exerciseId: snap.exerciseId,
        exerciseName: snap.exerciseName,
        trackingType: snap.trackingType,
        plannedWorkoutExerciseId: cur.plannedWorkoutExerciseId,
        swappedFromExerciseId: snap.swappedFromExerciseId,
        note: cur.note,
        ...(snap.eachSide !== undefined ? { eachSide: snap.eachSide } : {}),
        ...(snap.weightPerSide !== undefined ? { weightPerSide: snap.weightPerSide } : {}),
        ...(snap.tempo !== undefined ? { tempo: snap.tempo } : {}),
        sets,
        substituteId: snap.substituteId,
        substituteOptions: snap.substituteOptions,
        // Null, not absent: the server clears its copy only when the doc says so.
        swappedFrom: null,
      };
      // Sets whose kg is a converted one keep their mark, so they never pre-fill another set and the coach's planned number
      // wins; with keepTicks so do sets ticked on the other exercise. It rides in a snapshot of the exercise being done, which every reader takes as "no swap" (activeSwap).
      const marks = swapMarks(sets, (s) => weights.get(s.id)!.converted, keepTicks ? tickMarks(cur, snap.exerciseId, snap.done === undefined, isAssistedName(snap.exerciseName)) : []);
      if (marks.length > 0) return { ...restored, swappedFrom: { ...swapSnapshot(restored), done: marks } };
      return restored;
    },
    nowIso,
  );
}

/**
 * Adds a library exercise for this session only: a straight block of 3 empty sets (one row for cardio: startingRows). With `afterBlockId` ("+ Exercise"
 * on a page) it goes right after that block, in the same section (after a whole superset or pick-one group, never
 * inside one); without it, or for an unknown block, at the end of the workout, outside any section.
 */
export function addLogExercise(
  log: WorkoutLogDoc,
  ex: ExercisePick,
  makeId: () => string,
  nowIso: string,
  afterBlockId?: string | null,
): WorkoutLogDoc {
  if (log.blocks.length >= MAX_LOG_BLOCKS) return log;
  const blockId = makeId();
  // The same edit applied again (a save retried after a lost reply) adds nothing.
  if (log.blocks.some((b) => b.id === blockId)) return log;
  const at = afterBlockId ? log.blocks.findIndex((b) => b.id === afterBlockId) : -1;
  const block: LogBlockDoc = {
    id: blockId,
    sectionId: at >= 0 ? log.blocks[at]!.sectionId : null,
    pickedExerciseId: null,
    kind: 'straight',
    exercises: [
      {
        id: makeId(),
        exerciseId: ex.id,
        exerciseName: ex.name,
        trackingType: ex.trackingType,
        plannedWorkoutExerciseId: null,
        swappedFromExerciseId: null,
        note: null,
        substituteId: null,
        substituteOptions: [],
        ...(ex.perSide !== undefined ? { perSide: ex.perSide } : {}),
        ...(ex.equipment !== undefined ? { weightPerSide: weightIsEach(ex.equipment, ex.name) } : {}),
        sets: Array.from({ length: startingRows(ex.trackingType, DEFAULT_SETS, ex.defaultRows) }, () => ({
          id: makeId(),
          setType: 'normal' as const,
          target: emptyTarget(null),
          actualReps: null,
          actualWeightKg: null,
          actualDurationS: null,
          actualDistanceM: null,
          completedAt: null,
        })),
      },
    ],
  };
  const blocks = at >= 0 ? [...log.blocks.slice(0, at + 1), block, ...log.blocks.slice(at + 1)] : [...log.blocks, block];
  return touch(log, blocks, nowIso);
}

/** Why "Add to this superset" is off once the superset is full. */
export const SUPERSET_FULL = `A superset holds at most ${MAX_SUPERSET_EXERCISES} exercises.`;

/** The block can take one more exercise mid-workout: a superset with fewer than MAX_SUPERSET_EXERCISES. */
export function canAddToSuperset(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): boolean {
  const block = log.blocks.find((b) => b.id === blockId);
  return block?.kind === 'superset' && !isAmrap(block) && block.exercises.length < MAX_SUPERSET_EXERCISES;
}

/**
 * "Add to this superset": a library exercise joins the superset for this session only, as its last exercise, with
 * one open working set per round so it lines up with the others (round n is each exercise's n-th working set).
 * Each set copies, from the exercise that was last, that round's rest (the builder keeps the round rest on the last
 * exercise) and its reps or time target when the new exercise counts the same thing; weights start empty. Refused
 * (same object back) for a block that isn't a superset, or a full one (canAddToSuperset).
 */
export function addLogExerciseToSuperset(
  log: WorkoutLogDoc,
  ex: ExercisePick,
  blockId: string,
  makeId: () => string,
  nowIso: string,
): WorkoutLogDoc {
  if (!canAddToSuperset(log, blockId)) return log;
  const block = log.blocks.find((b) => b.id === blockId)!;
  const lastIndex = block.exercises.length - 1;
  const last = block.exercises[lastIndex]!;
  const rounds = supersetRoundSets(block);
  const { reps, duration } = usedFields(ex.trackingType);
  const from = usedFields(last.trackingType);
  const sets: LogSetDoc[] = Array.from({ length: Math.max(1, blockRoundCount(block)) }, (_, r) => {
    const idx = rounds[r]?.entries.find((e) => e.exerciseIndex === lastIndex)?.setIndexes.find((i) => last.sets[i]?.setType === 'normal');
    // No set of the last exercise in this round (an uneven superset): its last working set's rest, so the round
    // keeps resting as before (roundRestSeconds' fallback no longer applies once the new exercise fills the round).
    const lastWorking = [...last.sets].reverse().find((s) => s.setType === 'normal')?.target ?? null;
    const src = idx !== undefined ? last.sets[idx]!.target : lastWorking;
    return {
      id: makeId(),
      setType: 'normal',
      target: {
        ...emptyTarget(src?.restSeconds ?? null),
        repsMin: reps && from.reps ? (src?.repsMin ?? null) : null,
        repsMax: reps && from.reps ? (src?.repsMax ?? null) : null,
        durationS: duration && from.duration ? (src?.durationS ?? null) : null,
      },
      actualReps: null,
      actualWeightKg: null,
      actualDurationS: null,
      actualDistanceM: null,
      completedAt: null,
    };
  });
  const added: LogExerciseDoc = {
    id: makeId(),
    exerciseId: ex.id,
    exerciseName: ex.name,
    trackingType: ex.trackingType,
    plannedWorkoutExerciseId: null,
    swappedFromExerciseId: null,
    note: null,
    substituteId: null,
    substituteOptions: [],
    ...(ex.perSide !== undefined ? { perSide: ex.perSide } : {}),
    ...(ex.equipment !== undefined ? { weightPerSide: weightIsEach(ex.equipment, ex.name) } : {}),
    sets: sets.slice(0, MAX_SETS),
  };
  return touch(log, log.blocks.map((b) => (b.id === blockId ? { ...b, exercises: [...b.exercises, added] } : b)), nowIso);
}

/** "Superset with a new exercise" is possible: the block is a single (straight) exercise. */
export function canSupersetWithNew(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): boolean {
  const block = log.blocks.find((b) => b.id === blockId);
  return block?.kind === 'straight' && !isAmrap(block) && block.exercises.length === 1;
}

/**
 * "Superset with a new exercise" (exercise ••• menu, coach feedback 8 Dec): a single exercise and a library exercise
 * become a 2-exercise superset in its place, for this session only. The block keeps its id, place and section (the
 * screen stays on it), the exercise keeps everything it had; the new one joins as its second exercise exactly as "Add to
 * this superset" adds one (one open working set per round, that round's rest and reps or time target copied).
 * Refused (same object back) when canSupersetWithNew says no.
 */
export function supersetWithNewExercise(
  log: WorkoutLogDoc,
  ex: ExercisePick,
  blockId: string,
  makeId: () => string,
  nowIso: string,
): WorkoutLogDoc {
  if (!canSupersetWithNew(log, blockId)) return log;
  const asSuperset: WorkoutLogDoc = { ...log, blocks: log.blocks.map((b) => (b.id === blockId ? { ...b, kind: 'superset', pickedExerciseId: null } : b)) };
  const out = addLogExerciseToSuperset(asSuperset, ex, blockId, makeId, nowIso);
  return out === asSuperset ? log : out;
}

/**
 * "Superset with next": the block after `blockId` that a single exercise can be supersetted with, or null when it
 * can't. Allowed only from a single (straight) exercise, onto the very next block of the same section (never across
 * sections), when that block is a single exercise too, or a superset with room for one more (MAX_SUPERSET_EXERCISES).
 * Never with a pick-one group.
 */
export function supersetWithNextTarget(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): LogBlockDoc | null {
  const at = log.blocks.findIndex((b) => b.id === blockId);
  if (at < 0) return null;
  const block = log.blocks[at]!;
  const next = log.blocks[at + 1];
  if (!next || block.kind !== 'straight' || block.exercises.length !== 1 || isAmrap(block) || isAmrap(next)) return null;
  if (next.sectionId !== block.sectionId) return null;
  if (next.kind === 'straight') return next.exercises.length === 1 ? next : null;
  if (next.kind === 'superset') return next.exercises.length < MAX_SUPERSET_EXERCISES ? next : null;
  return null;
}

/** The menu label's name for that next block: its exercise, or a superset's exercises joined ("A + B"). */
export function supersetWithNextName(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): string | null {
  const next = supersetWithNextTarget(log, blockId);
  return next ? next.exercises.map((e) => e.exerciseName).join(' + ') : null;
}

/**
 * Makes a superset of a single exercise and the block after it (supersetWithNextTarget says when): with a single
 * exercise the two become a 2-exercise superset; with a superset this exercise joins it as its first exercise (it was
 * done before them). The merged block keeps this block's id and place (the screen stays on it); every exercise keeps
 * its id, sets, ticks, drops, warm-ups, targets and note. Rounds follow the usual superset rule (flow.ts: round n is
 * each exercise's n-th working set; an exercise with fewer sets sits the later rounds out). Refused (same object
 * back) when not allowed.
 */
export function supersetWithNext(log: WorkoutLogDoc, blockId: string, nowIso: string): WorkoutLogDoc {
  const next = supersetWithNextTarget(log, blockId);
  if (!next) return log;
  const blocks: LogBlockDoc[] = [];
  for (const b of log.blocks) {
    if (b.id === next.id) continue;
    blocks.push(b.id === blockId ? { ...b, kind: 'superset', pickedExerciseId: null, exercises: [...b.exercises, ...next.exercises] } : b);
  }
  return touch(log, blocks, nowIso);
}

/** One exercise "Superset with…" can pair this block with. `inSuperset`: it sits in another superset (the client is asked first). */
export type SupersetPartner = { logExerciseId: string; blockId: string; name: string; inSuperset: boolean };

/**
 * "Superset with…": every exercise of the same section that can join `blockId`, in workout order. The block must be a
 * single exercise or a superset with room for one more; the partners are exercises of other single blocks or other
 * supersets (never a pick-one group, never across sections). Empty when the block can't take one.
 */
export function supersetPartners(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): SupersetPartner[] {
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block || block.kind === 'choice' || isAmrap(block)) return [];
  if (block.kind === 'straight' ? block.exercises.length !== 1 : block.exercises.length >= MAX_SUPERSET_EXERCISES) return [];
  return log.blocks
    .filter((b) => b.id !== blockId && b.sectionId === block.sectionId && (b.kind === 'straight' || b.kind === 'superset') && !isAmrap(b))
    .flatMap((b) => b.exercises.map((e) => ({ logExerciseId: e.id, blockId: b.id, name: e.exerciseName, inSuperset: b.kind === 'superset' })));
}

/**
 * "Superset with…": the picked exercise joins `blockId` as a superset (a single exercise becomes a 2-exercise
 * superset; a superset takes it as its last exercise). The block keeps its id and place (the screen stays on it);
 * the exercise keeps its id, sets, ticks, drops and note. Taken from a single block, that block goes; taken from
 * another superset, that superset shrinks (left with one exercise it becomes a single exercise). Refused (same
 * object back) when supersetPartners doesn't list it.
 */
export function supersetWith(log: WorkoutLogDoc, blockId: string, logExerciseId: string, nowIso: string): WorkoutLogDoc {
  const partner = supersetPartners(log, blockId).find((p) => p.logExerciseId === logExerciseId);
  if (!partner) return log;
  const picked = log.blocks.find((b) => b.id === partner.blockId)!.exercises.find((e) => e.id === logExerciseId)!;
  const blocks: LogBlockDoc[] = [];
  for (const b of log.blocks) {
    if (b.id === blockId) blocks.push({ ...b, kind: 'superset', pickedExerciseId: null, exercises: [...b.exercises, picked] });
    else if (b.id === partner.blockId) {
      const rest = b.exercises.filter((e) => e.id !== logExerciseId);
      if (rest.length > 0) blocks.push({ ...b, kind: rest.length === 1 ? 'straight' : 'superset', exercises: rest });
    } else blocks.push(b);
  }
  return touch(log, blocks, nowIso);
}

/** "Remove from superset" is possible: the exercise is in a superset and the workout has room for one more block. */
export function canSplitFromSuperset(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string, logExerciseId: string): boolean {
  const block = log.blocks.find((b) => b.id === blockId);
  return block?.kind === 'superset' && !isAmrap(block) && block.exercises.some((e) => e.id === logExerciseId) && log.blocks.length < MAX_LOG_BLOCKS;
}

/**
 * "Remove from superset": the exercise leaves the superset for its own single block right after it (same section),
 * with its id, sets, ticks, drops and note. The superset keeps its id; left with one exercise it becomes a single
 * exercise. Refused (same object back) when canSplitFromSuperset says no.
 */
export function splitFromSuperset(
  log: WorkoutLogDoc,
  blockId: string,
  logExerciseId: string,
  makeId: () => string,
  nowIso: string,
): WorkoutLogDoc {
  if (!canSplitFromSuperset(log, blockId, logExerciseId)) return log;
  const blocks: LogBlockDoc[] = [];
  for (const b of log.blocks) {
    if (b.id !== blockId) {
      blocks.push(b);
      continue;
    }
    const ex = b.exercises.find((e) => e.id === logExerciseId)!;
    const rest = b.exercises.filter((e) => e.id !== logExerciseId);
    blocks.push({ ...b, kind: rest.length === 1 ? 'straight' : 'superset', exercises: rest });
    blocks.push({ id: makeId(), sectionId: b.sectionId, pickedExerciseId: null, kind: 'straight', exercises: [ex] });
  }
  return touch(log, blocks, nowIso);
}

export function removeLogExercise(log: WorkoutLogDoc, logExerciseId: string, nowIso: string): WorkoutLogDoc {
  if (!log.blocks.some((b) => b.exercises.some((e) => e.id === logExerciseId))) return log;
  // Taking one exercise out of an AMRAP would make it a different AMRAP mid-way; a one-exercise AMRAP goes whole.
  if (log.blocks.some((b) => isAmrap(b) && b.exercises.length > 1 && b.exercises.some((e) => e.id === logExerciseId))) return log;
  const blocks: LogBlockDoc[] = [];
  for (const b of log.blocks) {
    // Taking one option out of a pick-one group takes the whole group out.
    if (b.kind === 'choice' && b.exercises.some((e) => e.id === logExerciseId)) continue;
    const exercises = b.exercises.filter((e) => e.id !== logExerciseId);
    if (exercises.length === 0) continue;
    blocks.push(
      exercises.length === b.exercises.length
        ? b
        : { ...b, kind: exercises.length === 1 ? 'straight' : b.kind, exercises },
    );
  }
  return touch(log, blocks, nowIso);
}

/**
 * Sets (or with null, clears) the pick of a pick-one group; `logExerciseId` is the option's log exercise id.
 * Refused (same object back) for a block that is not a pick-one group, an id that is not one of its options, or
 * once the picked option has a done set and the id would change the pick. Values typed into an option that is
 * later left behind stay in the log, but only the picked option's sets ever count (flow, summary, volume).
 */
export function pickChoice(log: WorkoutLogDoc, blockId: string, logExerciseId: string | null, nowIso: string): WorkoutLogDoc {
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block || block.kind !== 'choice') return log;
  if (logExerciseId !== null && !block.exercises.some((e) => e.id === logExerciseId)) return log;
  if (block.pickedExerciseId === logExerciseId) return log;
  if (isChoiceLocked(block)) return log;
  return touch(
    log,
    log.blocks.map((b) => (b.id === blockId ? { ...b, pickedExerciseId: logExerciseId } : b)),
    nowIso,
  );
}

export function setExerciseNote(
  log: WorkoutLogDoc,
  logExerciseId: string,
  note: string | null,
  nowIso: string,
): WorkoutLogDoc {
  return mapExercise(log, logExerciseId, (ex) => ({ ...ex, note }), nowIso);
}

/**
 * The set ••• menu's "Per side" (coach feedback 8 Dec): marks the exercise Each side for this session, like the coach's
 * Each side option (the Sets card shows the "Each side" pill and "REPS EACH"). Same object back when nothing changes.
 */
export function setEachSide(log: WorkoutLogDoc, logExerciseId: string, on: boolean, nowIso: string): WorkoutLogDoc {
  return mapExercise(log, logExerciseId, (ex) => ((ex.eachSide === true) === on ? ex : { ...ex, eachSide: on }), nowIso);
}

/**
 * The workout's own note (the finish sheet writes the feeling and the note for the coach here). Blank is null; a
 * note past the schema's limit is cut so the doc stays valid. Refused (same object back) once the log is not in
 * progress, and when nothing changes.
 */
export function setLogNotes(log: WorkoutLogDoc, notes: string | null, nowIso: string): WorkoutLogDoc {
  if (log.status !== 'in_progress') return log;
  const next = notes === null || notes.trim() === '' ? null : notes.slice(0, LOG_NOTES_MAX);
  if (next === log.notes) return log;
  return { ...log, notes: next, lastActivityAt: nowIso, revision: log.revision + 1 };
}

const hasCompletedSet = (log: WorkoutLogDoc) =>
  log.blocks.some((b) => b.exercises.some((e) => e.sets.some((s) => s.completedAt !== null)));

/**
 * Finishes an in-progress log by hand: completed, finishedAt = now. Refused (same object back) when it is not
 * in progress or no set is ticked, because a completed log needs at least one completed set.
 */
export function finishLog(log: WorkoutLogDoc, nowIso: string): WorkoutLogDoc {
  if (log.status !== 'in_progress' || !hasCompletedSet(log)) return log;
  return {
    ...stopAmrapClocks(log, Date.parse(nowIso)),
    status: 'completed',
    finishedAt: nowIso,
    lastActivityAt: nowIso,
    autoFinished: false,
    revision: log.revision + 1,
  };
}

/**
 * Throws an in-progress log away by hand. Refused (same object back) once it is finished or discarded.
 * A hand discard is never auto-finished (like finishLog): a reopened log still carries the server's stored
 * auto_finished = true, and keeping it would bring the "set aside" card back for the workout just thrown away.
 */
export function discardLog(log: WorkoutLogDoc, nowIso: string): WorkoutLogDoc {
  if (log.status !== 'in_progress') return log;
  return { ...log, status: 'discarded', lastActivityAt: nowIso, autoFinished: false, revision: log.revision + 1 };
}

/**
 * "Add missed sets": puts a log finished automatically back in progress, within 24 h of its finish (canReopen).
 * The finish time and the auto-finished flag are cleared and the activity time is now, so the idle timers start
 * again; the ticked sets are kept. Refused (same object back) for anything canReopen refuses.
 * The server keeps its stored auto_finished only while the log is reopened. A manual finish afterwards
 * (finishLog, autoFinished false) ends with auto_finished = false on the server, so the log is then locked.
 */
export function reopenLog(log: WorkoutLogDoc, nowIso: string): WorkoutLogDoc {
  if (!canReopen(log, Date.parse(nowIso))) return log;
  // An AMRAP clock still going when the log was finished stops as of that finish: it never runs again.
  const stopAt = Math.min(Date.parse(nowIso), Date.parse(log.finishedAt ?? log.lastActivityAt));
  return {
    ...stopAmrapClocks(log, stopAt),
    status: 'in_progress',
    finishedAt: null,
    autoFinished: false,
    lastActivityAt: nowIso,
    revision: log.revision + 1,
  };
}

/**
 * Ticks the set when it is open and unticks it when it is ticked, deciding from this doc (the stored one), not
 * from what a screen last showed. `completed` is the new state, or null when the set is not in the log.
 */
export function toggleSet(
  log: WorkoutLogDoc,
  setId: string,
  nowIso: string,
): { log: WorkoutLogDoc; completed: boolean | null } {
  for (const b of log.blocks) {
    for (const e of b.exercises) {
      const s = e.sets.find((x) => x.id === setId);
      if (!s) continue;
      if ((s.completedAt === null && isUnpickedSet(log, setId)) || inAmrapSet(log, setId)) return { log, completed: null };
      return s.completedAt === null
        ? { log: completeSet(log, setId, nowIso), completed: true }
        : { log: uncompleteSet(log, setId, nowIso), completed: false };
    }
  }
  return { log, completed: null };
}
