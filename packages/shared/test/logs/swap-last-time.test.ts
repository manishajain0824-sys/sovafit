import { describe, expect, it } from 'vitest';
import { bodyweightDropPlan, loggerSetValues } from '../../src/logs/logger-v2';
import { completeAllSets } from '../../src/logs/coach-session';
import { dropPlan } from '../../src/logs/drops';
import type { ResultSet } from '../../src/logs/format';
import { completeSet, swapLogExercise, undoSwapLogExercise, uncompleteSet, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { prefillLastTime, progressionHistoryFromRows, suggestionForLogExercise } from '../../src/progression/progression';
import { addStraightBlock, emptyWorkout, type ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

// After a swap the exercise on the row pre-fills from its OWN numbers: last time's, or sets ticked since the swap. Never from
// a set done on the other exercise (doneBeforeSwapSetIds, the personal bests' rule).
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const T2 = '2026-12-24T10:10:00.000Z';
const SQUAT: ExercisePick = { id: uuid(), name: 'Barbell Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const PRESS: ExercisePick = { id: uuid(), name: 'Leg Press', trackingType: 'weight_reps', equipment: 'Machine' };
const PULLUP: ExercisePick = { id: uuid(), name: 'Pull-Up', trackingType: 'reps', equipment: 'Bodyweight' };
const DIP: ExercisePick = { id: uuid(), name: 'Chest Dip', trackingType: 'reps', equipment: 'Bodyweight' };

const start = (e: ExercisePick): WorkoutLogDoc => {
  const d = addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid);
  const block = d.blocks[0]!;
  const plan = { ...d, blocks: [{ ...block, exercises: [{ ...block.exercises[0]!, sets: block.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: null, targetRepsMin: null, targetRepsMax: null })) }] }] };
  return startLogFromWorkout(WorkoutDoc.parse(plan), uuid, T0);
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const tick = (l: WorkoutLogDoc, i: number, kg: number, reps: number, at = T1) => completeSet(updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: reps }), sid(l, i), at);
const swap = (l: WorkoutLogDoc, to: ExercisePick) => swapLogExercise(l, ex(l).id, to, T1);
const last = (kg: number, reps: number): ResultSet[] => [{ setType: 'normal', actualReps: reps, actualWeightKg: kg, actualDurationS: null, actualDistanceM: null }];
const fill = (l: WorkoutLogDoc, i: number, lastTime: ResultSet[] = last(40, 12)) => {
  const v = resolveSetValues(ex(l), sid(l, i), lastTime);
  return [v.weightKg, v.reps];
};
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('pre-fill after a swap', () => {
  it('takes the new exercise’s last time, not the set done before the swap', () => {
    const l = tick(start(SQUAT), 0, 100, 5);
    expect(fill(l, 1)).toEqual([100, 5]); // no swap: carried, as always
    expect(fill(swap(l, PRESS), 1)).toEqual([40, 12]);
    expect(fill(json(swap(l, PRESS)), 2)).toEqual([40, 12]); // saved and read again
  });

  it('is empty when the new exercise has no last time', () => {
    expect(fill(swap(tick(start(SQUAT), 0, 100, 5), PRESS), 1, [])).toEqual([null, null]);
  });

  it('carries a set done on the new exercise', () => {
    const l = tick(swap(tick(start(SQUAT), 0, 100, 5), PRESS), 1, 45, 10, T2);
    expect(fill(l, 2)).toEqual([45, 10]);
  });

  it('keeps the done set’s own numbers', () => {
    expect(fill(swap(tick(start(SQUAT), 0, 100, 5), PRESS), 0)).toEqual([100, 5]);
  });

  it('ticked again after the swap: done on the new exercise, so it carries', () => {
    let l = swap(tick(start(SQUAT), 0, 100, 5), PRESS);
    l = completeSet(uncompleteSet(l, sid(l, 0), T2), sid(l, 0), T2);
    expect(fill(l, 1)).toEqual([100, 5]);
  });

  it('swapped back with the picker: the original’s own set carries, the other’s doesn’t', () => {
    const l = swap(tick(swap(tick(start(SQUAT), 0, 100, 5), PRESS), 1, 45, 10, T2), SQUAT);
    expect(fill(l, 2)).toEqual([100, 5]);
  });

  it('Undo: every tick counts for the original again', () => {
    const l = tick(swap(tick(start(SQUAT), 0, 100, 5), PRESS), 1, 45, 10, T2);
    expect(fill(undoSwapLogExercise(l, ex(l).id, T2), 2)).toEqual([45, 10]);
  });

  it('no marks (swapped by an older build) carries as before', () => {
    const l = swap(tick(start(SQUAT), 0, 100, 5), PRESS);
    const snap = { ...ex(l).swappedFrom! };
    delete snap.done;
    const old = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), swappedFrom: snap }] }] };
    expect(fill(old, 1)).toEqual([100, 5]);
  });

  it('Mark all fills the open sets from last time', () => {
    const l = swap(tick(start(SQUAT), 0, 100, 5), PRESS);
    const done = completeAllSets(l, l.blocks[0]!.id, () => last(40, 12), T2);
    expect(ex(done).sets.map((s) => s.actualWeightKg)).toEqual([100, ...ex(l).sets.slice(1).map(() => 40)]);
  });

  it('added weight on a bodyweight exercise follows the same rule', () => {
    const l = swap(tick(start(PULLUP), 0, 25, 5), DIP);
    expect(loggerSetValues(ex(l), sid(l, 1), last(10, 8))).toMatchObject({ weightKg: 10, reps: 8 });
  });
});

describe('a drop set after a swap', () => {
  it('does not start from a set done on the other exercise', () => {
    const l = tick(start(SQUAT), 0, 100, 5);
    expect(dropPlan(ex(l), sid(l, 0), 'kg', [])?.weightKg).toBe(75);
    expect(dropPlan(ex(swap(l, PRESS)), sid(l, 0), 'kg', [])).toMatchObject({ weightKg: null });
  });

  it('nor its added weight on a bodyweight exercise', () => {
    const l = tick(start({ ...PULLUP, trackingType: 'weight_reps' }), 0, 25, 5);
    expect(bodyweightDropPlan(ex(l), sid(l, 0), 'kg')?.weightKg).toBe(17.5);
    expect(bodyweightDropPlan(ex(swap(l, { ...DIP, trackingType: 'weight_reps' })), sid(l, 0), 'kg')?.weightKg).toBeNull();
  });
});

describe('the suggested weight', () => {
  // As progression_history returns them: a set done on the other exercise is not done and has no numbers.
  const row = (session: number, kg: number | null, reps: number | null) => ({ exercise_id: PRESS.id, session, set_type: 'normal', completed: kg !== null, actual_reps: reps, actual_weight_kg: kg, primary_muscles: ['quadriceps'] });
  const planned = (() => {
    const l = start(PRESS);
    const e = ex(l);
    return { ...e, sets: e.sets.slice(0, 2).map((s) => ({ ...s, target: { ...s.target, repsMin: 8, repsMax: 10 } })) };
  })();

  it('holds after a workout swapped half way, and pre-fills the new exercise’s own number', () => {
    const history = progressionHistoryFromRows([row(1, null, null), row(1, 45, 10), row(2, 40, 10), row(2, 40, 10)], []);
    expect(suggestionForLogExercise(planned, history, 'kg')).toBeNull();
    expect(prefillLastTime(planned, last(45, 10), history, 'kg')).toEqual(last(45, 10));
  });

  it('builds on the last full workout of the new exercise when the swapped one had none of its sets', () => {
    const history = progressionHistoryFromRows([row(1, 40, 10), row(1, 40, 10)], []);
    expect(suggestionForLogExercise(planned, history, 'kg')).toMatchObject({ change: 'up', fromWeightKg: 40 });
  });
});
