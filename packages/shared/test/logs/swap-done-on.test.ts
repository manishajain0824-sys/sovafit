// Which exercise a ticked set was done on, through every kind of swap: written by swapLogExercise into swappedFrom.done,
// read by doneBeforeSwapSetIds (the sets that never count for a best of the exercise the row is now).
import { describe, expect, it } from 'vitest';
import { liftsByExercise } from '../../src/awards/prs';
import { programWeeks } from '../../src/progression/program-progress';
import { draftEdits } from '../../src/logs/draft-edits';
import { activeSwap, addLogSet, completeSet, MAX_LOG_SETS, removeLogSet, swapLogExercise, uncompleteSet, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { removeLogSets, restoreLogSets, setRemoval } from '../../src/logs/set-removal';
import { LogSwapSnapshot, parseLogSwapSnapshotLenient, parseWorkoutLogDocLenient, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { convertedWeightSetIds, doneBeforeSwapSetIds } from '../../src/logs/swap-weight';
import { exerciseTallies } from '../../src/progress/recap';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const pick = (name: string, equipment: string, trackingType: ExercisePick['trackingType'] = 'weight_reps'): ExercisePick => ({ id: uuid(), name, trackingType, equipment });
const A = pick('Barbell Squat', 'Barbell');
const B = pick('Barbell Row', 'Barbell');
const C = pick('Barbell Curl', 'Barbell');
const DB = pick('Dumbbell Row', 'Dumbbell');
const PUSH = pick('Push Up', 'Bodyweight', 'reps');

const at = (min: number, ms = '000') => `2026-12-24T10:${String(min).padStart(2, '0')}:00.${ms}Z`;
const start = (e: ExercisePick) => startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid)), uuid, at(0));
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const tick = (l: WorkoutLogDoc, i: number, kg: number, iso: string) => completeSet(updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 5 }), sid(l, i), iso);
const swap = (l: WorkoutLogDoc, to: ExercisePick, iso = at(10)) => swapLogExercise(l, ex(l).id, to, iso);
const undo = (l: WorkoutLogDoc) => undoSwapLogExercise(l, ex(l).id, at(20));
/** The places (0-based) of the sets left out. */
const out = (l: WorkoutLogDoc) => ex(l).sets.flatMap((s, i) => (doneBeforeSwapSetIds(ex(l)).has(s.id) ? [i] : []));
const mapEx = (l: WorkoutLogDoc, fn: (e: ReturnType<typeof ex>) => object): WorkoutLogDoc =>
  ({ ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), ...fn(ex(l)) }] }] });
/** What an older build leaves: a snapshot without marks. */
const noMarks = (l: WorkoutLogDoc) =>
  mapEx(l, (e) => {
    const snap = { ...e.swappedFrom! };
    delete snap.done;
    return { swappedFrom: snap };
  });

describe('doneBeforeSwapSetIds', () => {
  it('a set ticked before the swap is left out, one ticked after is not', () => {
    expect(out(tick(swap(tick(start(A), 0, 100, at(5)), B), 1, 60, at(15)))).toEqual([0]);
  });

  it('no swap, and a swap before any tick, leave nothing out', () => {
    expect(out(tick(start(A), 0, 100, at(5)))).toEqual([]);
    expect(out(tick(swap(start(A), B), 0, 100, at(15)))).toEqual([]);
  });

  it('un-ticked and ticked again after the swap: done on the new exercise', () => {
    const l = swap(tick(start(A), 0, 100, at(5)), B);
    expect(out(uncompleteSet(l, sid(l, 0), at(11)))).toEqual([]);
    expect(out(completeSet(uncompleteSet(l, sid(l, 0), at(11)), sid(l, 0), at(12)))).toEqual([]);
  });

  it('a number edited or corrected with the tick kept is still the old exercise’s set', () => {
    const l = swap(tick(start(A), 0, 100, at(5)), B);
    expect(out(updateActual(l, sid(l, 0), { actualWeightKg: 105 }))).toEqual([0]);
  });

  it('the same moment written another way is the same tick (server +00:00, trimmed zeros, microseconds)', () => {
    for (const [mark, server] of [['120', '.12+00:00'], ['120', '.120000+00:00'], ['123', '.123456+00:00'], ['000', '+00:00']] as const) {
      const l = swap(tick(start(A), 0, 100, at(5, mark)), B);
      const read = mapEx(l, (e) => ({ sets: e.sets.map((s, i) => (i === 0 ? { ...s, completedAt: `2026-12-24T10:05:00${server}` } : s)) }));
      expect(out(read), server).toEqual([0]);
    }
  });

  it('chains: each set belongs to the exercise it was ticked on', () => {
    let l = swap(tick(start(A), 0, 100, at(5)), B);
    l = swap(tick(l, 1, 60, at(12)), C, at(13));
    expect(out(l)).toEqual([0, 1]);
    // Back to B (not the original): B's own set counts again, A's never.
    l = swap(tick(l, 2, 30, at(14)), B, at(15));
    expect(out(l)).toEqual([0, 2]);
    // Back to A by the picker: only A's.
    expect(out(swap(l, A, at(16)))).toEqual([1, 2]);
  });

  it('back to the original by the picker reads as no swap, and a later swap still knows every set', () => {
    let l = swap(tick(swap(tick(start(A), 0, 100, at(5)), B), 1, 60, at(12)), A, at(13));
    expect(activeSwap(ex(l))).toBeNull();
    expect(out(l)).toEqual([1]);
    l = swap(l, C, at(14));
    expect(activeSwap(ex(l))?.exerciseId).toBe(A.id);
    expect(out(l)).toEqual([0, 1]);
    expect(out(swap(l, B, at(15)))).toEqual([0]);
  });

  it('back by the picker with nothing ticked on the other exercise saves no snapshot, as before', () => {
    expect(ex(swap(swap(tick(start(A), 0, 100, at(5)), B), A, at(13))).swappedFrom).toBeNull();
  });

  it('the Undo button means the swap was a mistake: every tick counts for the original', () => {
    const l = undo(tick(swap(tick(start(A), 0, 100, at(5)), B), 1, 60, at(12)));
    expect(out(l)).toEqual([]);
    expect(ex(l).swappedFrom).toBeNull();
  });

  it('a converted weight and the exercise share one entry per set', () => {
    const l = swap(tick(start(A), 0, 100, at(5)), DB);
    expect(ex(l).swappedFrom?.done).toEqual([{ setId: sid(l, 0), convertedKg: 50, exerciseId: A.id, completedAt: at(5), assisted: false }]);
    expect([...convertedWeightSetIds(ex(l))]).toEqual([sid(l, 0)]);
    expect(out(l)).toEqual([0]);
  });

  it('survives a save and read, and a merge from another tab', () => {
    const base = swap(tick(start(A), 0, 100, at(5)), DB);
    expect(out(parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(base))).data!)).toEqual([0]);
    const merged = draftEdits(base, tick(base, 1, 40, at(15))).edits.reduce((l, e) => e(l), base);
    expect(out(merged)).toEqual([0]);
  });
});

describe('unknown: no entry that says so counts as before', () => {
  it('a swap by an older build (no marks) leaves nothing out', () => {
    expect(out(noMarks(swap(tick(start(A), 0, 100, at(5)), B)))).toEqual([]);
  });

  it('an entry with only a converted weight, or an unreadable time, leaves nothing out', () => {
    const l = swap(tick(start(A), 0, 100, at(5)), DB);
    const withDone = (done: unknown) => mapEx(l, (e) => ({ swappedFrom: { ...e.swappedFrom!, done } }));
    expect(out(withDone([{ setId: sid(l, 0), convertedKg: 50 }]))).toEqual([]);
    expect(out(withDone([{ setId: sid(l, 0), exerciseId: A.id }]))).toEqual([]);
    expect(out(withDone([{ setId: sid(l, 0), exerciseId: A.id, completedAt: 'nonsense' }]))).toEqual([]);
  });

  it('an older build’s swap taken back by the picker never costs the original its own set', () => {
    expect(out(swap(noMarks(swap(tick(start(A), 0, 100, at(5)), B)), A, at(13)))).toEqual([]);
  });
});

describe('at most one entry per set there is', () => {
  /** 30 sets, all ticked on A, swapped to B. */
  const full = () => {
    let l = start(A);
    while (ex(l).sets.length < MAX_LOG_SETS) l = addLogSet(l, ex(l).id, uuid, at(1));
    for (let i = 0; i < MAX_LOG_SETS; i += 1) l = tick(l, i, 100, at(5));
    return swap(l, B);
  };

  it('a removed set’s entry goes at the next swap: 31 sets in all, the log still reads and Undo still works', () => {
    let l = full();
    expect(ex(l).swappedFrom!.done).toHaveLength(30);
    const gone = sid(l, 3);
    l = addLogSet(removeLogSet(l, ex(l).id, gone, at(11)), ex(l).id, uuid, at(11));
    expect(ex(l).sets).toHaveLength(30);
    l = swap(tick(l, 29, 60, at(12)), C, at(13));
    const snap = ex(l).swappedFrom!;
    expect(snap.done).toHaveLength(30);
    expect(snap.done!.map((d) => d.setId)).not.toContain(gone);
    expect(LogSwapSnapshot.safeParse(snap).success).toBe(true);
    const read = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(l))).data!;
    expect(activeSwap(ex(read))?.exerciseId).toBe(A.id);
    expect(ex(undo(read)).exerciseId).toBe(A.id);
    expect(out(read)).toHaveLength(30);
  });

  it('a deleted set put back keeps its entry', () => {
    const l = swap(tick(start(A), 0, 100, at(5)), B);
    const r = setRemoval(ex(l), sid(l, 0))!;
    const back = restoreLogSets(removeLogSets(l, [r], at(11)), [r], at(12));
    expect(out(back)).toEqual([0]);
  });
});

describe('what leaves the sets out', () => {
  const swapped = (from: ExercisePick, to: ExercisePick) => tick(swap(tick(start(from), 0, 100, at(5)), to), 1, 60, at(15));

  it('bests and the summary skip them; every other set stays', () => {
    const l = swapped(A, B);
    expect(liftsByExercise(l).get(B.id)?.map((x) => x.weightKg)).toEqual([60]);
    expect(exerciseTallies(l).get(B.id)).toMatchObject({ heaviestKg: 60, bestReps: 5 });
    // An exercise with no set of its own has no best at all, and the old one gets none either.
    const none = swap(tick(start(A), 0, 100, at(5)), B);
    expect([...liftsByExercise(none).keys()]).toEqual([]);
    expect(exerciseTallies(none).size).toBe(0);
  });

  it('a reps-only exercise: the most reps are its own', () => {
    const from = start(A);
    let l = swap(completeSet(updateActual(from, sid(from, 0), { actualWeightKg: 20, actualReps: 40 }), sid(from, 0), at(5)), PUSH);
    l = completeSet(updateActual(l, sid(l, 1), { actualReps: 12 }), sid(l, 1), at(15));
    expect(exerciseTallies(l).get(PUSH.id)?.bestReps).toBe(12);
  });

  it('program weeks: the top set skips them, volume and set count don’t', () => {
    const l = { ...swapped(A, B), status: 'completed' as const, finishedAt: at(30) };
    const w = programWeeks({ startDate: '2026-12-21', weeks: 1 }, [l], 'UTC');
    expect(w.totals[0]).toMatchObject({ sets: 2, volumeKg: 800 });
    expect(w.exercises).toEqual([{ exerciseId: B.id, name: B.name, weeks: [{ week: 1, weightKg: 60, reps: 5 }] }]);
  });

  it('what award_inputs sends (the marks alone, no sets or options) reads the same', () => {
    const l = swapped(A, B);
    const { exerciseId, exerciseName, trackingType, swappedFromExerciseId, done } = ex(l).swappedFrom!;
    const slim = parseLogSwapSnapshotLenient(JSON.parse(JSON.stringify({ exerciseId, exerciseName, trackingType, swappedFromExerciseId, sets: [], done })));
    expect(slim).not.toBeNull();
    expect(liftsByExercise(mapEx(l, () => ({ swappedFrom: slim }))).get(B.id)?.map((x) => x.weightKg)).toEqual([60]);
  });

  it('an old log gives exactly what it gave', () => {
    const old = noMarks(swapped(A, B));
    expect(liftsByExercise(old).get(B.id)?.map((x) => x.weightKg)).toEqual([100, 60]);
    expect(exerciseTallies(old).get(B.id)?.heaviestKg).toBe(100);
  });
});
