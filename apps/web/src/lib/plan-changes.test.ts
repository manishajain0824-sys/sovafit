import { describe, expect, it } from 'vitest';
import { changesFromPlan, type PlanChangeLogRow } from './plan-changes';

const plan = {
  blocks: [
    { kind: 'straight' as const, exercises: [{ id: 'we-1', exerciseId: 'ex-bench', exerciseName: 'Dumbbell Bench Press', substitutes: [] }] },
    { kind: 'straight' as const, exercises: [{ id: 'we-2', exerciseId: 'ex-squat', exerciseName: 'Squat', substitutes: [{ exerciseId: 'ex-goblet' }] }] },
  ],
};

const ex = (position: number, exerciseId: string, name: string, planned: string | null, done = true) => ({
  position,
  exercise_id: exerciseId,
  planned_workout_exercise_id: planned,
  exercises: { name },
  log_sets: [{ completed_at: done ? '2026-11-30T10:00:00Z' : null }],
});

describe('changesFromPlan', () => {
  it('is null when the log did the plan (a coach substitute counts as the plan)', () => {
    const log: PlanChangeLogRow = {
      log_blocks: [
        { position: 1, log_exercises: [ex(0, 'ex-goblet', 'Goblet Squat', 'we-2')] },
        { position: 0, log_exercises: [ex(0, 'ex-bench', 'Dumbbell Bench Press', 'we-1')] },
      ],
    };
    expect(changesFromPlan(plan, log)).toBeNull();
  });

  it('summarises a swap and an added exercise', () => {
    const log: PlanChangeLogRow = {
      log_blocks: [
        { position: 0, log_exercises: [ex(0, 'ex-pushup', 'Push-up', 'we-1')] },
        { position: 1, log_exercises: [ex(0, 'ex-squat', 'Squat', 'we-2')] },
        { position: 2, log_exercises: [ex(0, 'ex-plank', 'Plank', null)] },
      ],
    };
    expect(changesFromPlan(plan, log)).toBe('Push-up instead of Dumbbell Bench Press · +1 exercise');
  });

  it('counts a planned exercise with nothing ticked as removed', () => {
    const log: PlanChangeLogRow = {
      log_blocks: [
        { position: 0, log_exercises: [ex(0, 'ex-bench', 'Dumbbell Bench Press', 'we-1')] },
        { position: 1, log_exercises: [ex(0, 'ex-squat', 'Squat', 'we-2', false)] },
      ],
    };
    expect(changesFromPlan(plan, log)).toBe('−1 exercise');
  });
});
