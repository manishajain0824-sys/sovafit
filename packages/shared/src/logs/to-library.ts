import { isAmrap } from './amrap';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';
import { fitSetTargets } from '../workouts/targets';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc, WorkoutSetDoc } from '../workouts/schema';

/** The builder's usual rest, for a set with none planned (an exercise the client added). */
const DEFAULT_REST = 90;
/** A Library workout's limits (WorkoutDoc): what a log can hold beyond them is left out. */
const MAX_SETS = 20;
const MAX_BLOCKS = 30;

export type LoggedWorkoutDocResult = { ok: true; doc: WorkoutDoc } | { ok: false; code: 'log_nothing_done' };

const positive = (v: number | null | undefined): number | null => (v !== null && v !== undefined && v > 0 ? v : null);

/** One done set as a planned set: what was done becomes the target. */
function plannedSet(s: LogSetDoc, ex: LogExerciseDoc, first: boolean, makeId: () => string): WorkoutSetDoc {
  const reps = positive(s.actualReps);
  // A drop set must follow another set: one whose set before it wasn't done starts the exercise as a normal set.
  const setType = first && s.setType === 'drop' ? 'normal' : s.setType;
  const set: WorkoutSetDoc = {
    id: makeId(),
    setType,
    targetRepsMin: reps,
    targetRepsMax: reps,
    targetWeightKg: positive(s.actualWeightKg),
    targetDurationS: positive(s.actualDurationS),
    targetDistanceM: positive(s.actualDistanceM),
    targetInclinePct: s.actualInclinePct ?? null,
    targetLevel: s.actualLevel ?? null,
    toFailure: setType !== 'warmup' && s.target.toFailure,
    restSeconds: setType === 'drop' ? 0 : (s.target.restSeconds ?? DEFAULT_REST),
    note: null,
  };
  return fitSetTargets(ex.trackingType, set);
}

/** The exercise as it was done (a swap's or a free-added exercise's own fields), or null when no set was done. */
function plannedExercise(ex: LogExerciseDoc, makeId: () => string): WorkoutExerciseDoc | null {
  const done = ex.sets.filter((s) => s.completedAt !== null).slice(0, MAX_SETS);
  if (done.length === 0) return null;
  return {
    id: makeId(),
    exerciseId: ex.exerciseId,
    exerciseName: ex.exerciseName,
    trackingType: ex.trackingType,
    note: ex.note,
    eachSide: ex.eachSide === true,
    weightPerSide: ex.weightPerSide === true,
    tempo: ex.tempo ?? null,
    sets: done.map((s, i) => plannedSet(s, ex, i === 0, makeId)),
    substitutes: [],
  };
}

/**
 * A done AMRAP as the coach planned it (AMRAP plan section 3: carry the plan, drop the score): the same time, name,
 * exercises and reps per round, one set each; the rounds and totals stay in the log.
 */
function plannedAmrap(block: LogBlockDoc, makeId: () => string): WorkoutBlockDoc[] {
  if (!block.amrap || !block.exercises.some((e) => e.sets.some((s) => s.completedAt !== null))) return [];
  const exercises = block.exercises.map((ex): WorkoutExerciseDoc => {
    const t = ex.sets[0]?.target;
    const set: WorkoutSetDoc = {
      id: makeId(),
      setType: 'normal',
      targetRepsMin: t?.repsMin ?? null,
      targetRepsMax: t?.repsMax ?? null,
      targetWeightKg: null,
      targetDurationS: null,
      targetDistanceM: null,
      targetInclinePct: null,
      targetLevel: null,
      toFailure: false,
      restSeconds: t?.restSeconds ?? 0,
      note: null,
    };
    return {
      id: makeId(),
      exerciseId: ex.exerciseId,
      exerciseName: ex.exerciseName,
      trackingType: ex.trackingType,
      note: ex.note,
      eachSide: ex.eachSide === true,
      weightPerSide: ex.weightPerSide === true,
      tempo: ex.tempo ?? null,
      sets: [set],
      substitutes: [],
    };
  });
  const kind = exercises.length >= 2 ? 'superset' : 'straight';
  return [{ id: makeId(), sectionId: block.sectionId, kind, amrap: { seconds: block.amrap.seconds, name: block.amrap.name }, exercises }];
}

/** A log block's done exercises as Library blocks: a pick-one group is the option chosen, a superset of one is straight. */
function plannedBlocks(block: LogBlockDoc, makeId: () => string): WorkoutBlockDoc[] {
  if (isAmrap(block)) return plannedAmrap(block, makeId);
  const source = block.kind === 'choice' ? block.exercises.filter((e) => e.id === block.pickedExerciseId) : block.exercises;
  const exercises = source.flatMap((e) => {
    const p = plannedExercise(e, makeId);
    return p ? [p] : [];
  });
  if (exercises.length === 0) return [];
  if (block.kind === 'superset' && exercises.length >= 2) {
    return [{ id: makeId(), sectionId: block.sectionId, kind: 'superset', exercises }];
  }
  return exercises.map((e) => ({ id: makeId(), sectionId: block.sectionId, kind: 'straight', exercises: [e] }));
}

/**
 * "Save to Library" for a done workout (coach feedback 27b, 8 Dec): what the client actually did, as a new Library
 * workout the coach edits later. Each exercise as done (a swap is the exercise done instead, a free-added one is kept),
 * only its done sets, each set's actual reps, weight, time, distance, incline and level becoming its target (a range
 * of one: "9 reps"); the set's planned rest and "to failure" stay. Exercises with nothing done, a pick-one group's
 * other options and substitutes are left out, and sections left empty go. The workout's own notes are about that day,
 * so they stay behind (as in saveToLibrary); each exercise's coach note goes with it. New ids throughout.
 */
export function loggedWorkoutDoc(log: WorkoutLogDoc, makeId: () => string): LoggedWorkoutDocResult {
  const sectionIds = new Map(log.sections.map((s) => [s.id, makeId()]));
  const blocks = log.blocks.flatMap((b) => plannedBlocks(b, makeId));
  // Sections in the log's order, each one's blocks together (a free-added exercise may sit apart from its section).
  const rank = (b: WorkoutBlockDoc) => (b.sectionId === null ? -1 : log.sections.findIndex((s) => s.id === b.sectionId));
  const ordered = blocks
    .map((b, i) => ({ b, i, r: rank(b) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.b)
    .slice(0, MAX_BLOCKS);
  if (ordered.length === 0) return { ok: false, code: 'log_nothing_done' };
  const used = new Set(ordered.map((b) => b.sectionId));
  return {
    ok: true,
    doc: {
      id: makeId(),
      name: log.name,
      notes: null,
      sections: log.sections.filter((s) => used.has(s.id)).map((s) => ({ id: sectionIds.get(s.id)!, name: s.name })),
      blocks: ordered.map((b) => ({ ...b, sectionId: b.sectionId === null ? null : (sectionIds.get(b.sectionId) ?? null) })),
    },
  };
}
