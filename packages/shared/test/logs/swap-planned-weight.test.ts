import { describe, expect, it } from 'vitest';
import { completeAllSets } from '../../src/logs/coach-session';
import { dropPlan } from '../../src/logs/drops';
import type { ResultSet } from '../../src/logs/format';
import { addLogSet, completeSet, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { chooseSubstitute } from '../../src/logs/substitutes';
import { prefillLastTime, progressionHistoryFromRows, suggestionForLogExercise } from '../../src/progression/progression';
import { addStraightBlock, emptyWorkout, type ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

// The coach's planned weight was typed for the planned exercise (Manager, 25 Dec 2026): a free swap drops it, whatever the
// new exercise's weight means, and swapping back brings it back exactly. The rest of the plan stays.
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const pick = (name: string, equipment: string, trackingType: ExercisePick['trackingType'] = 'weight_reps'): ExercisePick => ({ id: uuid(), name, trackingType, equipment });
const SQUAT = pick('Barbell Squat', 'Barbell');
const PRESS = pick('Leg Press', 'Machine');
const GOBLET = pick('Dumbbell Lunge', 'Dumbbell');
const PLANK = pick('Plank', 'Bodyweight', 'time');

const start = (kg: number | null = 82.5): WorkoutLogDoc => {
  const d = addStraightBlock(emptyWorkout(uuid, 'W'), SQUAT, uuid);
  const block = d.blocks[0]!;
  const e = block.exercises[0]!;
  const sets = e.sets.map((s, i) => ({ ...s, targetWeightKg: kg === null ? null : kg + i, targetRepsMin: 6, targetRepsMax: 8, restSeconds: 90 }));
  return startLogFromWorkout(WorkoutDoc.parse({ ...d, blocks: [{ ...block, exercises: [{ ...e, sets }] }] }), uuid, T0);
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const swap = (l: WorkoutLogDoc, to: ExercisePick) => swapLogExercise(l, ex(l).id, to, T1);
const undo = (l: WorkoutLogDoc) => undoSwapLogExercise(l, ex(l).id, T1);
const targets = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.target);
const saved = (l: WorkoutLogDoc) => WorkoutLogDoc.parse(JSON.parse(JSON.stringify(l)));
const LAST: ResultSet[] = [{ setType: 'normal', actualReps: 12, actualWeightKg: 40, actualDurationS: null, actualDistanceM: null }];

describe('the planned weight after a free swap', () => {
  it('goes, also when both weights mean the same; the rest of the plan stays', () => {
    const l = start();
    for (const to of [PRESS, GOBLET]) expect(targets(swap(l, to))).toEqual(targets(l).map((t) => ({ ...t, weightKg: null })));
  });

  it('leaves an open set with the new exercise’s own last time, else empty; the planned reps still win', () => {
    const l = swap(start(), PRESS);
    expect(resolveSetValues(ex(l), sid(l, 0), LAST)).toMatchObject({ weightKg: 40, reps: 8 });
    expect(resolveSetValues(ex(l), sid(l, 0), [])).toMatchObject({ weightKg: null, reps: 8 });
  });

  it('comes back exactly: picker or Undo, over other exercises, after a save', () => {
    const l = start();
    const routes = [[PRESS], [PRESS, GOBLET], [GOBLET, PRESS], [PRESS, PLANK, GOBLET]];
    for (const route of routes) {
      const there = route.reduce((d, to) => saved(swap(d, to)), l);
      for (const back of [undo(there), swap(there, SQUAT)]) {
        expect(targets(back)).toEqual(targets(l));
        expect(targets(saved(back))).toEqual(targets(l));
      }
    }
  });

  it('and goes and comes back again on a second round', () => {
    const l = start();
    const again = swap(swap(swap(l, PRESS), SQUAT), PRESS);
    expect(targets(again).every((t) => t.weightKg === null)).toBe(true);
    expect(targets(swap(again, SQUAT))).toEqual(targets(l));
  });

  it('touches no ticked set and no typed number', () => {
    let l = start();
    l = completeSet(updateActual(l, sid(l, 0), { actualWeightKg: 90, actualReps: 5 }), sid(l, 0), T1);
    l = updateActual(l, sid(l, 1), { actualWeightKg: 60 });
    const s = swap(l, PRESS);
    expect(ex(s).sets.map((x) => [x.actualWeightKg, x.actualReps, x.completedAt])).toEqual(ex(l).sets.map((x) => [x.actualWeightKg, x.actualReps, x.completedAt]));
  });

  it('a set added after the swap has none, and gets the plan’s at Undo', () => {
    const l = swap(start(), PRESS);
    const more = addLogSet(l, ex(l).id, uuid, T1);
    expect(ex(more).sets.at(-1)!.target.weightKg).toBeNull();
    expect(ex(undo(more)).sets.at(-1)!.target.weightKg).toBe(targets(start()).at(-1)!.weightKg);
  });

  it('Mark all, a drop set and Auto progression no longer read it', () => {
    const l = swap(start(), PRESS);
    expect(ex(completeAllSets(l, l.blocks[0]!.id, () => LAST, T1)).sets.map((s) => s.actualWeightKg)).toEqual(ex(l).sets.map(() => 40));
    expect(dropPlan(ex(l), sid(l, 0), 'kg', [])?.weightKg ?? null).toBeNull();
    const row = { exercise_id: PRESS.id, session: 1, set_type: 'normal' as const, completed: true, actual_reps: 8, actual_weight_kg: 40, primary_muscles: ['quads'] };
    const history = progressionHistoryFromRows([row, row, row], []);
    expect(suggestionForLogExercise(ex(l), history, 'kg')?.weightKg).toBeGreaterThan(40);
    expect(prefillLastTime(ex(l), LAST, history, 'kg')[0]!.actualWeightKg).toBeGreaterThan(40);
  });
});

describe('what keeps its planned weight', () => {
  it('a log swapped by an older build: nothing changes on load, only a new swap clears it', () => {
    const l = start();
    const old = swap(l, PRESS);
    const e = { ...ex(old), sets: ex(old).sets.map((s, i) => ({ ...s, target: targets(l)[i]! })) };
    delete e.swappedFrom;
    const loaded = saved({ ...old, blocks: [{ ...old.blocks[0]!, exercises: [e] }] });
    expect(targets(loaded)).toEqual(targets(l));
    const next = swap(loaded, GOBLET);
    expect(targets(next).every((t) => t.weightKg === null)).toBe(true);
    expect(targets(undo(next))).toEqual(targets(l));
  });

  it('a substitute the coach set keeps its own plan, and a free swap from it brings that back', () => {
    const l = start();
    const subTargets = targets(l).map((t) => ({ ...t, weightKg: 55 }));
    const option = (id: string | null, p: ExercisePick, sets: ReturnType<typeof targets>) => ({ substituteId: id, exerciseId: p.id, exerciseName: p.name, trackingType: p.trackingType, eachSide: false, weightPerSide: false, tempo: null, sets: sets.map((target) => ({ setType: 'normal' as const, target })) });
    const sub = uuid();
    const withSub = WorkoutLogDoc.parse({ ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), substituteOptions: [option(null, SQUAT, targets(l)), option(sub, PRESS, subTargets)] }] }] });
    const chosen = chooseSubstitute(withSub, ex(withSub).id, sub, uuid, T1);
    expect(ex(chosen).exerciseId).toBe(PRESS.id);
    expect(targets(chosen).map((t) => t.weightKg)).toEqual(subTargets.map(() => 55));
    const away = swap(chosen, GOBLET);
    expect(targets(away).every((t) => t.weightKg === null)).toBe(true);
    expect(targets(undo(away))).toEqual(targets(chosen));
  });
});
