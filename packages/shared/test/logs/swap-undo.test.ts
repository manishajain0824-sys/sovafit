import { describe, expect, it } from 'vitest';
import { activeSwap, addLogSet, completeSet, completeSetWith, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { LogSwapSnapshot, WorkoutLogDoc, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { chooseSubstitute, isSubstituteLocked } from '../../src/logs/substitutes';
import { logRowToDoc } from '../../src/logs/tree';
import type { LogTreeRow } from '../../src/logs/tree';
import { addStraightBlock, addSubstitute, emptyWorkout, updateExerciseOptions } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const T0 = '2026-11-25T10:00:00.000Z';
const T1 = '2026-11-25T10:05:00.000Z';
const T2 = '2026-11-25T10:10:00.000Z';
const SQUAT: ExercisePick = { id: uuid(), name: 'Barbell Squat', trackingType: 'weight_reps' };
const BENCH: ExercisePick = { id: uuid(), name: 'Dumbbell Bench Press', trackingType: 'weight_reps' };
const PUSHUPS: ExercisePick = { id: uuid(), name: 'Pushups', trackingType: 'reps' };
const HACK: ExercisePick = { id: uuid(), name: 'Barbell Hack Squat', trackingType: 'weight_reps' };
const SPLIT: ExercisePick = { id: uuid(), name: 'Split Squats', trackingType: 'reps' };
const PLANK: ExercisePick = { id: uuid(), name: 'Plank', trackingType: 'time' };

/** Barbell Squat (3 × 8–10 @ 60 kg, tempo 3-1-1-0) then Dumbbell Bench Press with a Pushups substitute. */
function workout(): WorkoutDoc {
  let d = emptyWorkout(uuid, 'Lower Body A');
  d = addStraightBlock(d, SQUAT, uuid);
  d = addStraightBlock(d, BENCH, uuid);
  const b0 = d.blocks[0]!;
  d = updateExerciseOptions(d, b0.id, b0.exercises[0]!.id, { tempo: '3-1-1-0', eachSide: false });
  const b1 = d.blocks[1]!;
  d = addSubstitute(d, b1.id, b1.exercises[0]!.id, PUSHUPS, uuid);
  return WorkoutDoc.parse(d);
}

const start = () => startLogFromWorkout(workout(), uuid, T0);
const squat = (log: WorkoutLogDoc) => log.blocks[0]!.exercises[0]!;
const bench = (log: WorkoutLogDoc) => log.blocks[1]!.exercises[0]!;
const valid = (l: WorkoutLogDoc) => {
  const r = WorkoutLogDoc.safeParse(l);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues)).toBe(true);
};
/** The doc as the server and the phone see it: JSON, without undefined keys. */
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('swapLogExercise keeps the exercise before the swap', () => {
  it('snapshots the exercise, its tempo and its targets on the first swap', () => {
    const log = start();
    const before = squat(log);
    const out = swapLogExercise(log, before.id, HACK, T1);
    const ex = squat(out);
    expect(ex.exerciseName).toBe('Barbell Hack Squat');
    expect(ex.swappedFrom).toMatchObject({
      exerciseId: SQUAT.id,
      exerciseName: 'Barbell Squat',
      trackingType: 'weight_reps',
      swappedFromExerciseId: null,
      tempo: '3-1-1-0',
    });
    expect(ex.swappedFrom!.sets.map((s) => s.id)).toEqual(before.sets.map((s) => s.id));
    expect(ex.swappedFrom!.sets[0]!.target).toEqual(before.sets[0]!.target);
    valid(out);
  });

  it('a second swap keeps the first snapshot (Undo goes back to the original)', () => {
    const log = start();
    const id = squat(log).id;
    const twice = swapLogExercise(swapLogExercise(log, id, HACK, T1), id, SPLIT, T2);
    expect(squat(twice).exerciseName).toBe('Split Squats');
    expect(squat(twice).swappedFrom!.exerciseName).toBe('Barbell Squat');
    const undone = undoSwapLogExercise(twice, id, T2);
    expect(squat(undone).exerciseName).toBe('Barbell Squat');
  });

  it('picking the exercise it already is changes nothing: a swap back applied twice keeps the plan', () => {
    const log = start();
    const id = squat(log).id;
    expect(swapLogExercise(log, id, SQUAT, T1)).toBe(log);
    const back = swapLogExercise(swapLogExercise(log, id, HACK, T1), id, SQUAT, T2);
    expect(swapLogExercise(back, id, SQUAT, T2)).toBe(back);
    expect(squat(back).tempo).toBe('3-1-1-0');
  });

  it('swapping back to the original exercise is an Undo', () => {
    const log = start();
    const id = squat(log).id;
    const back = swapLogExercise(swapLogExercise(log, id, PLANK, T1), id, SQUAT, T2);
    expect(squat(back)).toEqual({ ...squat(log), swappedFrom: null });
  });
});

describe('undoSwapLogExercise', () => {
  it('restores the original exactly when nothing was done meanwhile', () => {
    const log = start();
    const id = squat(log).id;
    const undone = undoSwapLogExercise(swapLogExercise(log, id, PLANK, T1), id, T2);
    expect(squat(undone)).toEqual({ ...squat(log), swappedFrom: null });
    expect(undone.revision).toBe(log.revision + 2);
    expect(undone.lastActivityAt).toBe(T2);
    valid(undone);
  });

  it('a set added after the swap is a normal set after Undo, even when the last set was to failure (22 Dec)', () => {
    const log0 = start();
    const id = squat(log0).id;
    const log = {
      ...log0,
      blocks: log0.blocks.map((b, bi) => (bi !== 0 ? b : { ...b, exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((x, i) => (i === e.sets.length - 1 ? { ...x, target: { ...x.target, toFailure: true } } : x)) })) })),
    };
    const swapped = addLogSet(swapLogExercise(log, id, HACK, T1), id, uuid, T1);
    const undone = undoSwapLogExercise(swapped, id, T2);
    const sets = squat(undone).sets;
    expect(sets).toHaveLength(squat(log).sets.length + 1);
    expect(sets[sets.length - 2]!.target.toFailure).toBe(true);
    expect(sets[sets.length - 1]!.target.toFailure).toBe(false);
  });

  it('restores the coach substitutes, so Switch works again', () => {
    const log = start();
    const id = bench(log).id;
    const swapped = swapLogExercise(log, id, HACK, T1);
    expect(bench(swapped).substituteOptions).toEqual([]);
    const undone = undoSwapLogExercise(swapped, id, T2);
    expect(bench(undone).substituteOptions).toEqual(bench(log).substituteOptions);
    expect(bench(undone).substituteId).toBeNull();
    const switched = chooseSubstitute(undone, id, bench(undone).substituteOptions[1]!.substituteId, uuid, T2);
    expect(bench(switched).exerciseName).toBe('Pushups');
  });

  it('undoes a swap made while doing a substitute back to that substitute', () => {
    const log = start();
    const id = bench(log).id;
    const onSub = chooseSubstitute(log, id, bench(log).substituteOptions[1]!.substituteId, uuid, T1);
    const undone = undoSwapLogExercise(swapLogExercise(onSub, id, HACK, T1), id, T2);
    expect(bench(undone)).toEqual({ ...bench(onSub), swappedFrom: null });
    valid(undone);
  });

  it('keeps ticks made before and after the swap; numbers the swap cleared come back', () => {
    const log = start();
    const ex = squat(log);
    const [s1, s2, s3] = ex.sets.filter((s) => s.setType === 'normal');
    // Two sets ticked at 60 kg, then a swap to a bodyweight exercise (kg cleared), then set 3 ticked with 12 reps.
    let l = completeSetWith(log, s1!.id, { reps: 8, weightKg: 60, durationS: null, distanceM: null }, T1);
    l = completeSetWith(l, s2!.id, { reps: 9, weightKg: 60, durationS: null, distanceM: null }, T1);
    l = swapLogExercise(l, ex.id, SPLIT, T1);
    expect(squat(l).sets.find((s) => s.id === s1!.id)!.actualWeightKg).toBeNull();
    l = updateActual(l, s2!.id, { actualReps: 10 });
    l = completeSetWith(l, s3!.id, { reps: 12, weightKg: null, durationS: null, distanceM: null }, T2);
    const undone = squat(undoSwapLogExercise(l, ex.id, T2));
    const byId = (id: string) => undone.sets.find((s) => s.id === id)!;
    expect(byId(s1!.id)).toMatchObject({ actualReps: 8, actualWeightKg: 60, completedAt: T1 });
    // Typed after the swap: the newer number stays.
    expect(byId(s2!.id)).toMatchObject({ actualReps: 10, actualWeightKg: 60, completedAt: T1 });
    expect(byId(s3!.id)).toMatchObject({ actualReps: 12, actualWeightKg: null, completedAt: T2 });
    expect(byId(s3!.id).target).toEqual(s3!.target);
    expect(isSubstituteLocked(undone)).toBe(true);
    valid(undoSwapLogExercise(l, ex.id, T2));
  });

  it('clears numbers the original does not use, like a swap', () => {
    const log = start();
    const ex = squat(log);
    const s = ex.sets[1]!;
    let l = swapLogExercise(log, ex.id, PLANK, T1);
    l = updateActual(l, s.id, { actualDurationS: 45 });
    l = completeSet(l, s.id, T1);
    const undone = squat(undoSwapLogExercise(l, ex.id, T2));
    expect(undone.sets[1]).toMatchObject({ actualDurationS: null, completedAt: T1 });
  });

  it('a set added after the swap takes the original last working-set target', () => {
    const log = start();
    const ex = squat(log);
    let l = swapLogExercise(log, ex.id, PLANK, T1);
    l = addLogSet(l, ex.id, uuid, T1);
    const undone = squat(undoSwapLogExercise(l, ex.id, T2));
    expect(undone.sets).toHaveLength(ex.sets.length + 1);
    const lastWorking = [...ex.sets].reverse().find((s) => s.setType !== 'drop')!;
    expect(undone.sets.at(-1)!.target).toEqual(lastWorking.target);
  });

  it('is refused (same object) when the exercise was not swapped or is unknown', () => {
    const log = start();
    expect(undoSwapLogExercise(log, squat(log).id, T1)).toBe(log);
    expect(undoSwapLogExercise(log, uuid(), T1)).toBe(log);
    // A swap from an older phone build has no snapshot: nothing to undo.
    const old = swapLogExercise(log, squat(log).id, HACK, T1);
    const noSnap = { ...squat(old) };
    delete noSnap.swappedFrom;
    const oldDoc: WorkoutLogDoc = { ...old, blocks: [{ ...old.blocks[0]!, exercises: [noSnap] }, old.blocks[1]!] };
    expect(undoSwapLogExercise(oldDoc, squat(log).id, T2)).toBe(oldDoc);
  });
});

describe('Undo leaves alone what the coach did since the swap', () => {
  it('a number the coach cleared on purpose after the swap is not brought back', () => {
    const log = start();
    const ex = squat(log);
    const s1 = ex.sets.find((s) => s.setType === 'normal')!;
    let l = completeSetWith(log, s1.id, { reps: 8, weightKg: 60, durationS: null, distanceM: null }, T1);
    // Hack Squat uses kg too: the swap keeps 60, then the coach clears it.
    l = swapLogExercise(l, ex.id, HACK, T1);
    l = updateActual(l, s1.id, { actualWeightKg: null });
    const undone = squat(undoSwapLogExercise(l, ex.id, T2));
    expect(undone.sets.find((s) => s.id === s1.id)).toMatchObject({ actualReps: 8, actualWeightKg: null, completedAt: T1 });
  });
});

describe('activeSwap: a stale snapshot is no swap', () => {
  it('an older phone build swapping back to the original leaves a snapshot naming the exercise being done', () => {
    const log = start();
    const id = squat(log).id;
    const swapped = swapLogExercise(log, id, HACK, T1);
    expect(activeSwap(squat(swapped))?.exerciseName).toBe('Barbell Squat');
    // The old phone has no snapshot logic: it swaps the fields back and its save leaves swappedFrom as it was.
    const { swappedFrom } = squat(swapped);
    const phoneBack = swapLogExercise({ ...log, blocks: [{ ...log.blocks[0]!, exercises: [{ ...squat(log), swappedFrom: null }] }, log.blocks[1]!] }, id, SQUAT, T2);
    const stale: WorkoutLogDoc = { ...phoneBack, blocks: [{ ...phoneBack.blocks[0]!, exercises: [{ ...squat(phoneBack), exerciseId: SQUAT.id, exerciseName: 'Barbell Squat', swappedFrom }] }, phoneBack.blocks[1]!] };
    expect(activeSwap(squat(stale))).toBeNull();
    expect(undoSwapLogExercise(stale, id, T2)).toBe(stale);
    expect(activeSwap({ exerciseId: SQUAT.id })).toBeNull();
  });

  it('a new swap from a stale state takes a fresh snapshot, so Undo restores the exercise as it is now', () => {
    const log = start();
    const id = squat(log).id;
    const { swappedFrom } = squat(swapLogExercise(log, id, HACK, T1));
    // Back on Squat (older phone) with the old snapshot kept, and the client has since logged set 1 at 120 kg.
    const now = updateActual({ ...log, blocks: [{ ...log.blocks[0]!, exercises: [{ ...squat(log), swappedFrom }] }, log.blocks[1]!] }, squat(log).sets[0]!.id, { actualWeightKg: 120 });
    const again = swapLogExercise(now, id, PLANK, T2);
    expect(squat(again).swappedFrom!.exerciseName).toBe('Barbell Squat');
    const undone = undoSwapLogExercise(again, id, T2);
    expect(squat(undone).sets[0]!.actualWeightKg).toBe(120);
  });
});

describe('backward compatibility', () => {
  it('logs without swappedFrom still parse (older builds and older logs)', () => {
    const raw = json(start());
    for (const b of raw.blocks) for (const e of b.exercises) expect('swappedFrom' in e).toBe(false);
    expect(WorkoutLogDoc.safeParse(raw).success).toBe(true);
    expect(parseWorkoutLogDocLenient(raw).success).toBe(true);
  });

  it('a swapped log survives JSON and the strict and lenient parses, and undoes after', () => {
    const log = start();
    const id = squat(log).id;
    const swapped = json(swapLogExercise(log, id, PLANK, T1));
    const strict = WorkoutLogDoc.parse(swapped);
    const lenient = parseWorkoutLogDocLenient(swapped);
    expect(lenient.success).toBe(true);
    expect(squat(strict).swappedFrom!.exerciseName).toBe('Barbell Squat');
    expect(squat(lenient.data!)).toEqual(squat(strict));
    expect(squat(undoSwapLogExercise(strict, id, T2)).exerciseName).toBe('Barbell Squat');
  });

  it('the lenient read drops an unreadable snapshot instead of the whole log', () => {
    const log = start();
    const raw = json(swapLogExercise(log, squat(log).id, HACK, T1)) as unknown as {
      blocks: Array<{ exercises: Array<Record<string, unknown>> }>;
    };
    raw.blocks[0]!.exercises[0]!.swappedFrom = { exerciseId: 'not-a-uuid' };
    const r = parseWorkoutLogDocLenient(raw);
    expect(r.success).toBe(true);
    expect(r.data!.blocks[0]!.exercises[0]!.swappedFrom).toBeUndefined();
  });

  it('the lenient read keeps a snapshot with a tracking type this build does not know', () => {
    const first = start();
    const log = swapLogExercise(first, squat(first).id, HACK, T1);
    const raw = json(log) as unknown as { blocks: Array<{ exercises: Array<{ swappedFrom?: Record<string, unknown> }> }> };
    raw.blocks[0]!.exercises[0]!.swappedFrom!.trackingType = 'laps_from_the_future';
    const r = parseWorkoutLogDocLenient(raw);
    expect(r.success).toBe(true);
    expect(r.data!.blocks[0]!.exercises[0]!.swappedFrom!.exerciseName).toBe('Barbell Squat');
  });

  it('the lenient read cuts a snapshot name past 200 characters instead of dropping it', () => {
    const first = start();
    const raw = json(swapLogExercise(first, squat(first).id, HACK, T1)) as unknown as { blocks: Array<{ exercises: Array<{ swappedFrom?: Record<string, unknown> }> }> };
    raw.blocks[0]!.exercises[0]!.swappedFrom!.exerciseName = 'x'.repeat(250);
    expect(WorkoutLogDoc.safeParse(raw).success).toBe(false);
    const r = parseWorkoutLogDocLenient(raw);
    expect(r.success).toBe(true);
    expect(r.data!.blocks[0]!.exercises[0]!.swappedFrom!.exerciseName).toHaveLength(200);
  });

  it('LogSwapSnapshot fills the substitute defaults for a minimal snapshot', () => {
    const snap = LogSwapSnapshot.parse({
      exerciseId: SQUAT.id,
      exerciseName: 'Barbell Squat',
      trackingType: 'weight_reps',
      swappedFromExerciseId: null,
      sets: [],
    });
    expect(snap.substituteId).toBeNull();
    expect(snap.substituteOptions).toEqual([]);
  });
});

describe('logRowToDoc reads swapped_from', () => {
  const first = start();
  const doc = swapLogExercise(first, squat(first).id, HACK, T1);
  const ex = squat(doc);
  const row = (swapped_from: unknown): LogTreeRow => ({
    id: doc.id,
    workout_id: doc.workoutId,
    name: doc.name,
    status: doc.status,
    started_at: doc.startedAt,
    finished_at: null,
    last_activity_at: doc.lastActivityAt,
    auto_finished: false,
    revision: 1,
    notes: null,
    log_blocks: [
      {
        id: doc.blocks[0]!.id,
        position: 0,
        kind: 'straight',
        section_id: null,
        section_name: null,
        picked_exercise_id: null,
        log_exercises: [
          {
            id: ex.id,
            position: 0,
            exercise_id: ex.exerciseId,
            planned_workout_exercise_id: ex.plannedWorkoutExerciseId,
            swapped_from_exercise_id: ex.swappedFromExerciseId,
            note: null,
            substitute_id: null,
            substitute_options: [],
            swapped_from,
            exercises: { name: ex.exerciseName, tracking_type: 'weight_reps' },
            log_sets: [],
          },
        ],
      },
    ],
  });

  it('reads the snapshot back', () => {
    expect(squat(logRowToDoc(row(json(ex.swappedFrom)))).swappedFrom).toEqual(ex.swappedFrom);
  });

  it('leaves the key out when there is none or it cannot be read, so a save keeps the server copy', () => {
    expect('swappedFrom' in squat(logRowToDoc(row(null)))).toBe(false);
    expect('swappedFrom' in squat(logRowToDoc(row(undefined)))).toBe(false);
    expect('swappedFrom' in squat(logRowToDoc(row({ junk: true })))).toBe(false);
  });
});
