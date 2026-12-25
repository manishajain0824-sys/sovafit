import { WorkoutDoc, addStraightBlock, completeSetWith, emptyWorkout, startLogFromWorkout, swapLogExercise, undoSwapLogExercise, type ExercisePick, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import type { LastResults } from './log-api';
import { markAll, setRows } from './log-flow-model';

// After a swap the logger's boxes and Mark all use the new exercise's own last time, never the set done before the swap.
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-12-24T10:00:00.000Z';
const SQUAT: ExercisePick = { id: uuid(), name: 'Barbell Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const PRESS: ExercisePick = { id: uuid(), name: 'Leg Press', trackingType: 'weight_reps', equipment: 'Machine' };
const LAST: LastResults = {
  [PRESS.id]: { finishedAt: NOW, sets: [{ setType: 'normal', actualReps: 12, actualWeightKg: 40, actualDurationS: null, actualDistanceM: null }] },
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const squatDone = () => {
  const plan = WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), SQUAT, uuid));
  const log = startLogFromWorkout(plan, uuid, NOW);
  return completeSetWith(log, ex(log).sets[0]!.id, { reps: 5, weightKg: 100, durationS: null, distanceM: null }, NOW);
};
const boxes = (l: WorkoutLogDoc) => setRows(ex(l), 'kg', LAST[ex(l).exerciseId]?.sets ?? []).map((r) => r.cells.find((c) => c.field === 'weight')).map((c) => c?.value || c?.placeholder);

describe('the logger after a swap', () => {
  it('shows the new exercise’s last time in the open sets; Undo shows the old one’s again', () => {
    const log = squatDone();
    const now = swapLogExercise(log, ex(log).id, PRESS, NOW);
    expect(boxes(log).slice(0, 2)).toEqual(['100', '100']);
    expect(boxes(now).slice(0, 2)).toEqual(['100', '40']);
    expect(boxes(undoSwapLogExercise(now, ex(now).id, NOW)).slice(0, 2)).toEqual(['100', '100']);
  });

  it('Mark all saves those numbers', () => {
    const log = squatDone();
    const now = swapLogExercise(log, ex(log).id, PRESS, NOW);
    const sets = ex(markAll(now, [ex(now).id], LAST, NOW)).sets;
    expect(sets.map((s) => s.actualWeightKg)).toEqual([100, ...sets.slice(1).map(() => 40)]);
  });
});
