// FAILING ON PURPOSE (proof only, no fix yet). Plan: a set ticked before a free swap never counts as a personal best
// for the NEW exercise. The "control" tests pass today; the "RULE" tests fail until the fix lands.
import { describe, expect, it } from 'vitest';
import { awardContext } from '../../src/awards/history';
import { computeAward } from '../../src/awards/award';
import { strengthSeries } from '../../src/awards/strength-series';
import { heaviestSessions } from '../../src/progress/heaviest';
import { exerciseTallies } from '../../src/progress/recap';
import { completeSet, finishLog, swapLogExercise, updateActual } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { logVolumeKg } from '../../src/logs/summary';
import { startLogFromWorkout } from '../../src/logs/start';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from '../logs/fixture';

const A: ExercisePick = { id: uuid(), name: 'Barbell Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const B: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell' };
const C: ExercisePick = { id: uuid(), name: 'Barbell Curl', trackingType: 'weight_reps', equipment: 'Barbell' };

const at = (day: number, min: number) => `2026-12-${String(day).padStart(2, '0')}T10:${String(min).padStart(2, '0')}:00.000Z`;
const start = (e: ExercisePick, day: number) =>
  startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid)), uuid, at(day, 0));
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const tick = (l: WorkoutLogDoc, i: number, kg: number, iso: string) => {
  const id = ex(l).sets[i]!.id;
  return completeSet(updateActual(l, id, { actualWeightKg: kg, actualReps: 5 }), id, iso);
};
const swap = (l: WorkoutLogDoc, to: ExercisePick, iso: string) => swapLogExercise(l, ex(l).id, to, iso);

/** B's real history: 60 kg x 5, then the workout under test. */
const history = () => finishLog(tick(start(B, 1), 0, 60, at(1, 5)), at(1, 30));
const context = (log: WorkoutLogDoc) => awardContext([history(), log], log.id, 'UTC', at(20, 0));
const bestOfB = (log: WorkoutLogDoc) => context(log).records.find((r) => r.exerciseId === B.id && r.kind === 'heaviest')?.valueKg;
const prsOfB = (log: WorkoutLogDoc) =>
  computeAward({ ...context(log), owned: new Map(), rng: () => 0.99 }).prs.filter((p) => p.exerciseId === B.id);

/** A ticked at 100, swapped to B (both barbell totals), then B's own set at 60. */
const swapped = () => finishLog(tick(swap(tick(start(A, 8), 0, 100, at(8, 5)), B, at(8, 10)), 1, 60, at(8, 15)), at(8, 30));

describe('FAILING ON PURPOSE: sets ticked before a free swap and the new exercise’s bests', () => {
  it('control: the swap is same-meaning (100 stays 100) and B without the swap keeps its best of 60', () => {
    expect(ex(swapped()).sets.map((s) => s.actualWeightKg)).toEqual([100, 60, null]);
    const plain = finishLog(tick(start(B, 8), 0, 60, at(8, 5)), at(8, 30));
    expect(bestOfB(plain)).toBe(60);
    expect(prsOfB(plain)).toEqual([]);
  });

  it('control: the weight lifted counts both sets once', () => {
    expect(logVolumeKg(swapped())).toBe(100 * 5 + 60 * 5);
  });

  it('RULE: the stored best of B stays 60 (personal_records)', () => {
    expect(bestOfB(swapped())).toBe(60);
  });

  it('RULE: the award lists no personal best for B', () => {
    expect(prsOfB(swapped())).toEqual([]);
  });

  it('RULE: B’s Strength history shows 60 and no "Heaviest yet"', () => {
    const sessions = heaviestSessions(strengthSeries([history(), swapped()], B.id), 'weight');
    expect(sessions.map((s) => s.heaviest.weightKg)).toEqual([60, 60]);
    expect(sessions.some((s) => s.heaviestYet)).toBe(false);
  });

  it('RULE: the workout summary’s best set of B is 60', () => {
    expect(exerciseTallies(swapped()).get(B.id)?.heaviestKg).toBe(60);
  });

  it('RULE: A -> B (100 ticked on B) -> C: C’s best is only its own set', () => {
    const l = tick(swap(tick(swap(start(A, 8), B, at(8, 5)), 0, 100, at(8, 6)), C, at(8, 10)), 1, 30, at(8, 15));
    const done = finishLog(l, at(8, 30));
    expect(context(done).records.find((r) => r.exerciseId === C.id && r.kind === 'heaviest')?.valueKg).toBe(30);
  });

  it('RULE: a swap that changes the meaning (100 total -> 50 each) is no best for the dumbbells', () => {
    const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell' };
    const before = finishLog(tick(start(DB, 1), 0, 40, at(1, 5)), at(1, 30));
    const log = finishLog(tick(swap(tick(start(A, 8), 0, 100, at(8, 5)), DB, at(8, 10)), 1, 40, at(8, 15)), at(8, 30));
    const ctx = awardContext([before, log], log.id, 'UTC', at(20, 0));
    expect(ctx.records.find((r) => r.exerciseId === DB.id && r.kind === 'heaviest')?.valueKg).toBe(40);
  });
});
