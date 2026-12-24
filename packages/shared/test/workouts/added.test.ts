import { describe, expect, it } from 'vitest';
import { addedWorkoutPlan, addedWorkoutRefusal, addedWorkoutRows, addedWorkoutState, addedWorkoutVisible } from '../../src/workouts/added';
import { errorMessage } from '../../src/analytics/error-codes';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import type { WorkoutBlockDoc, WorkoutExerciseDoc, WorkoutSetDoc } from '../../src/workouts/schema';

const TODAY = '2026-12-24';
const row = (over: Partial<Parameters<typeof addedWorkoutVisible>[0]> = {}) => ({ id: 'a1', day: '2026-12-27', logId: null, ...over });

describe('addedWorkoutVisible', () => {
  it('shows on its day and before it, and is gone the next day', () => {
    expect(addedWorkoutVisible(row(), TODAY)).toBe(true);
    expect(addedWorkoutVisible(row(), '2026-12-27')).toBe(true);
    expect(addedWorkoutVisible(row(), '2026-12-28')).toBe(false);
  });
  it('hides once started: its log takes over', () => {
    expect(addedWorkoutVisible(row({ logId: 'l1' }), TODAY)).toBe(false);
  });
  it('hides when a log still on this phone carries its id, unless that log was discarded', () => {
    expect(addedWorkoutVisible(row(), TODAY, [{ addedWorkoutId: 'a1', status: 'in_progress' }])).toBe(false);
    expect(addedWorkoutVisible(row(), TODAY, [{ addedWorkoutId: 'a1', status: 'completed' }])).toBe(false);
    expect(addedWorkoutVisible(row(), TODAY, [{ addedWorkoutId: 'a1', status: 'discarded' }, { addedWorkoutId: 'a2', status: 'completed' }, { status: 'completed' }])).toBe(true);
  });
  it('hides a removed one', () => {
    expect(addedWorkoutVisible(row({ removedAt: '2026-12-24T10:00:00Z' }), TODAY)).toBe(false);
  });
});

describe('addedWorkoutState', () => {
  it('tells a blank one and one whose original is gone from one that can be opened', () => {
    expect(addedWorkoutState('blank', false)).toBe('blank');
    expect(addedWorkoutState('coach', true)).toBe('ready');
    expect(addedWorkoutState('past', false)).toBe('deleted');
  });
});

describe('addedWorkoutRefusal', () => {
  it('has its own words for every refusal of moving or removing one', () => {
    const codes = [
      { code: '22023', hint: 'started' },
      { code: '55000', hint: 'removed' },
      { code: '22023', hint: 'day' },
      { code: '42501' },
      { code: 'PT429', hint: 'client_paused' },
    ].map(addedWorkoutRefusal);
    expect(codes).toEqual(['added_started', 'added_removed', 'added_day', 'added_not_allowed', 'client_paused']);
    expect(new Set(codes.map((c) => errorMessage(c!))).size).toBe(5);
  });
  it('leaves anything else to the caller', () => {
    expect(addedWorkoutRefusal({ code: 'XX000' })).toBeNull();
    expect(addedWorkoutRefusal({ code: '22023', hint: null })).toBeNull();
  });
});

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const set = (over: Partial<WorkoutSetDoc> = {}): WorkoutSetDoc => ({
  id: id(), setType: 'normal', targetRepsMin: null, targetRepsMax: null, targetWeightKg: null, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null, ...over,
});
const ex = (name: string, trackingType: WorkoutExerciseDoc['trackingType'], sets: WorkoutSetDoc[], over: Partial<WorkoutExerciseDoc> = {}): WorkoutExerciseDoc => ({
  id: id(), exerciseId: id(), exerciseName: name, trackingType, note: null, sets, substitutes: [], ...over,
});
const block = (kind: WorkoutBlockDoc['kind'], ...exercises: WorkoutExerciseDoc[]): WorkoutBlockDoc => ({ id: id(), sectionId: null, kind, exercises });
const three = (over: Partial<WorkoutSetDoc>) => [set(over), set(over), set(over)];
const lines = (...blocks: WorkoutBlockDoc[]) => addedWorkoutRows({ blocks }, 'kg').map((r) => [r.name, r.sets]);

describe('addedWorkoutRows', () => {
  it('words equal sets as drawn', () => {
    expect(
      lines(
        block('straight', ex('Plank', 'time', three({ targetDurationS: 45 }))),
        block('superset', ex('Dead Bug', 'reps', three({ targetRepsMin: 10, targetRepsMax: 10 }), { eachSide: true }), ex('Side Plank', 'time', three({ targetDurationS: 30 }), { perSide: 'side' })),
      ),
    ).toEqual([
      ['Plank', '3 × 45 sec'],
      ['Dead Bug', '3 × 10 each side'],
      ['Side Plank', '3 × 30 sec each side'],
    ]);
  });
  it('adds the weight, ranges and longer times', () => {
    expect(
      lines(
        block('straight', ex('Squat', 'weight_reps', three({ targetRepsMin: 8, targetRepsMax: 10, targetWeightKg: 60 }))),
        block('straight', ex('Lunge', 'weight_reps', three({ targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 10 }), { perSide: 'leg' })),
        block('straight', ex('Wall Sit', 'time', [set({ targetDurationS: 90 })])),
      ),
    ).toEqual([
      ['Squat', '3 × 8–10 · 60 kg'],
      ['Lunge', '3 × 8 each leg · 10 kg'],
      ['Wall Sit', '1 × 1:30'],
    ]);
  });
  it('lists sets that differ, counts sets with no target, and names a pick-one group', () => {
    const [a, b, c] = lines(
      block('straight', ex('Bench', 'weight_reps', [set({ targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 40 }), set({ targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 50 })])),
      block('straight', ex('Curl', 'weight_reps', three({}))),
      block('choice', ex('Row', 'reps', three({ targetRepsMin: 12, targetRepsMax: 12 })), ex('Pulldown', 'reps', three({ targetRepsMin: 12, targetRepsMax: 12 }))),
    );
    expect(a).toEqual(['Bench', '40 kg × 10, 50 kg × 8']);
    expect(b).toEqual(['Curl', '3 sets']);
    expect(c).toEqual(['Pick one: Row or Pulldown', '3 × 12']);
  });
});

describe('addedWorkoutPlan', () => {
  it('is what the client will do again: the exercises they did, with their targets, never the numbers logged', () => {
    const target = { repsMin: 10, repsMax: 10, weightKg: 20, durationS: null, distanceM: null, toFailure: false, restSeconds: 60 };
    const logSet = (done: boolean) => ({ id: id(), setType: 'normal' as const, target, actualReps: done ? 7 : null, actualWeightKg: done ? 30 : null, actualDurationS: null, actualDistanceM: null, completedAt: done ? '2026-12-20T10:00:00Z' : null });
    const logEx = (name: string, done: boolean) => ({
      id: id(), exerciseId: id(), exerciseName: name, trackingType: 'weight_reps' as const, plannedWorkoutExerciseId: null, swappedFromExerciseId: null, note: null, sets: [logSet(done), logSet(done)], substituteId: null, substituteOptions: [],
    });
    const log = {
      id: id(), workoutId: null, name: 'Core', status: 'completed', startedAt: '2026-12-20T10:00:00Z', finishedAt: '2026-12-20T10:30:00Z', lastActivityAt: '2026-12-20T10:30:00Z', autoFinished: false, revision: 3, notes: null, sections: [],
      blocks: [logEx('Press', true), logEx('Skipped', false)].map((e) => ({ id: id(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [e] })),
    } as WorkoutLogDoc;
    expect(addedWorkoutRows(addedWorkoutPlan(log), 'kg')).toEqual([{ key: expect.any(String), name: 'Press', sets: '2 × 10 · 20 kg' }]);
  });
});
