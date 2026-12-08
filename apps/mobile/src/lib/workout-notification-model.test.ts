import { WorkoutDoc, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { applyLockTicks, lockCardPlan, type LockTick } from './lock-card-model';
import {
  WORKOUT_CATEGORY_ID,
  openTarget,
  progressDots,
  queueTick,
  tickFromAction,
  workoutDataOf,
  workoutNotification,
} from './workout-notification-model';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-12-08T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const LB = 0.45359237;

const set = (over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType: 'normal',
  targetRepsMin: 10,
  targetRepsMax: 10,
  targetWeightKg: 45 * LB,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
  ...over,
});
const exercise = (name: string, sets: unknown[]) => ({ id: uuid(), exerciseId: uuid(), exerciseName: name, trackingType: 'weight_reps', note: null, sets });
const block = (kind: string, exercises: unknown[]) => ({ id: uuid(), sectionId: null, kind, exercises });

function logOf(blocks: unknown[]): WorkoutLogDoc {
  return startLogFromWorkout(WorkoutDoc.parse({ id: uuid(), name: 'Upper body A', notes: null, sections: [], blocks }), uuid, NOW);
}

/** RDL 2 × 45 lb × 10, then bench 1 × 45 lb × 10. */
const small = () => logOf([block('straight', [exercise('Dumbbell Romanian Deadlift', [set(), set()])]), block('straight', [exercise('Bench Press', [set()])])]);

const planOf = (log: WorkoutLogDoc) => lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
const tickOf = (log: WorkoutLogDoc, setId: string, id = 't1'): LockTick => ({
  id,
  logId: log.id,
  setId,
  values: { reps: 10, weightKg: 45 * LB, durationS: null, distanceM: null },
  at: NOW,
});

describe('workoutNotification', () => {
  it('shows the iPhone card: exercise, set and numbers, progress, next set, with ✓ Log set', () => {
    const log = small();
    const first = log.blocks[0].exercises[0].sets[0].id;
    const shown = workoutNotification(planOf(log), []);
    expect(shown).toMatchObject({
      title: 'Dumbbell Romanian Deadlift',
      subtitle: 'Upper body A · Exercise 1 of 2',
      body: 'Set 1 of 2 · 45 lb × 10\n◉○\nNext: Set 2 · 45 lb × 10',
      categoryIdentifier: WORKOUT_CATEGORY_ID,
      data: { kind: 'workout', logId: log.id, setId: first, values: { reps: 10 }, finish: false },
    });
  });

  it('moves to the next set once a ✓ is queued, before the app applies it (as the iPhone card does)', () => {
    const log = small();
    const first = log.blocks[0].exercises[0].sets[0].id;
    const shown = workoutNotification(planOf(log), [tickOf(log, first)]);
    expect(shown.body).toBe('Set 2 of 2 · 45 lb × 10\n●◉\nNext: Bench Press · 45 lb × 10');
  });

  it('follows sets logged in the app', () => {
    const log = small();
    const first = log.blocks[0].exercises[0].sets[0].id;
    const after = applyLockTicks(log, [tickOf(log, first)]).log;
    expect(workoutNotification(planOf(after), []).body.startsWith('Set 2 of 2')).toBe(true);
  });

  it('says "All sets done" with a tap to finish, without the button, after the last set', () => {
    const log = small();
    const ids = log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((s) => s.id)));
    const shown = workoutNotification(planOf(log), ids.map((id, i) => tickOf(log, id, `t${i}`)));
    expect(shown).toMatchObject({ title: 'All sets done', categoryIdentifier: null, data: { finish: true, setId: null, values: null } });
    expect(shown.body).toBe('Upper body A · 2 of 2 exercises\nTap to finish');
  });

  it('has no button on a pick-one group: it opens the app to choose', () => {
    const log = logOf([block('choice', [exercise('Bike sprints', [set()]), exercise('Sled push', [set()])])]);
    const shown = workoutNotification(planOf(log), []);
    expect(shown).toMatchObject({ title: 'Bike sprints or Sled push', categoryIdentifier: null, data: { values: null } });
    expect(shown.body).toBe('Choose an exercise in the app');
  });

  it('has no button on a set with no numbers yet', () => {
    const log = logOf([block('straight', [exercise('Push-up', [set({ targetRepsMin: null, targetRepsMax: null, targetWeightKg: null })])])]);
    const shown = workoutNotification(planOf(log), []);
    expect(shown.categoryIdentifier).toBeNull();
    expect(shown.body).toContain('Enter the numbers in the app');
  });
});

describe('ticks and taps', () => {
  it('reads its own data back and ignores anything else', () => {
    expect(workoutDataOf({ kind: 'reminder', logId: 'x' })).toBeNull();
    expect(workoutDataOf(null)).toBeNull();
    expect(workoutDataOf({ kind: 'workout', logId: 'l', setId: 's', values: { reps: 8, weightKg: 'x' }, finish: false })).toEqual({
      kind: 'workout',
      logId: 'l',
      setId: 's',
      values: { reps: 8, weightKg: null, durationS: null, distanceM: null },
      finish: false,
    });
  });

  it('✓ Log set queues the shown set with the shown numbers; nothing to log gives no tick', () => {
    const data = workoutDataOf({ kind: 'workout', logId: 'l', setId: 's', values: { reps: 10, weightKg: 20 }, finish: false })!;
    expect(tickFromAction(data, new Date(NOW), 'a')).toEqual({ id: 'a', logId: 'l', setId: 's', values: data.values, at: NOW });
    expect(tickFromAction({ ...data, values: null }, new Date(NOW), 'a')).toBeNull();
  });

  it('drops a double press for the same set', () => {
    const log = small();
    const first = log.blocks[0].exercises[0].sets[0].id;
    const q = queueTick([tickOf(log, first, 'a')], tickOf(log, first, 'b'));
    expect(q.map((t) => t.id)).toEqual(['a']);
  });

  it('opens the logger on the set, or its finish sheet', () => {
    const base = { kind: 'workout' as const, logId: 'l', values: null };
    expect(openTarget({ ...base, setId: 's', finish: false })).toEqual({ pathname: '/log/[id]', params: { id: 'l', set: 's' } });
    expect(openTarget({ ...base, setId: null, finish: true })).toEqual({ pathname: '/log/[id]', params: { id: 'l', finish: '1' } });
  });

  it('draws progress as dots', () => {
    const step = planOf(small()).steps[0];
    expect(progressDots({ ...step, segments: ['done', 'current', 'todo'] })).toBe('●◉○');
  });
});
