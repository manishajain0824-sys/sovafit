// The sheet's past workouts name (and count) only the exercises doing one again copies.
import { describe, expect, it, vi } from 'vitest';

const set = (completedAt: string | null) => ({ completed_at: completedAt });
const exercise = (id: string, position: number, completedAt: string | null) => ({
  id: `le-${id}`,
  position,
  exercise_id: `00000000-0000-4000-8000-00000000000${id}`,
  planned_workout_exercise_id: null,
  exercises: { name: `Exercise ${id}` },
  log_sets: [set(completedAt)],
});
const AT = '2026-12-20T10:00:00.000Z';
const tables: Record<string, unknown> = {
  workspace_members: { workspace_id: 'ws' },
  workouts: [],
  workout_logs: [
    {
      id: 'log1',
      workout_id: null,
      any_time_workout_id: null,
      name: 'Upper A',
      finished_at: AT,
      log_blocks: [{ position: 0, kind: 'superset', picked_exercise_id: null, log_exercises: [exercise('1', 0, AT), exercise('2', 1, null), exercise('3', 2, AT)] }],
    },
  ],
  // Exercise 3 is gone (deleted since): only 1 and 2 are still usable.
  exercises: ['1', '2'].map((id) => ({ id: `00000000-0000-4000-8000-00000000000${id}`, workspace_id: null })),
};
function query(data: unknown) {
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok) };
  for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'not', 'limit', 'in', 'maybeSingle']) q[m] = () => q;
  return q;
}

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ myUserId: () => Promise.resolve('u1') }));
vi.mock('./log-api', () => ({ fetchLog: () => Promise.resolve(null) }));
vi.mock('./workouts-api', () => ({ fetchMyCoachName: () => Promise.resolve(null), fetchWorkoutDetail: () => Promise.resolve(null) }));
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => query(tables[table]) } }));

import { fetchPickerData } from './workout-swap-api';

describe('fetchPickerData', () => {
  it('lists the exercises a past workout would copy', async () => {
    const data = await fetchPickerData(null);
    expect(data.repeat.map((r) => r.exerciseNames)).toEqual([['Exercise 1']]);
  });
});
