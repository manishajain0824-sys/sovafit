import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

// Which plan a finished log is compared with, and which session page an open one leads to.

const loadLog = vi.fn();
vi.mock('@/lib/logs', () => ({ loadLog: (...a: unknown[]): unknown => loadLog(...a) }));
vi.mock('@/app/(coach)/clients/[clientId]/client', () => ({ loadClient: () => Promise.resolve({ id: 'c1', name: 'Anika Rao' }) }));
vi.mock('@/lib/training-now', () => ({ loadTrainingNow: () => Promise.resolve({ panes: [] }), pickActivePane: () => null }));
vi.mock('@/lib/weight-each', async (load) => ({ ...(await load<typeof import('@/lib/weight-each')>()), loadEachExerciseIds: () => Promise.resolve([]) }));

import { loadLogPage } from './log-page-data';

/** Answers every read with nothing, and remembers which tables were asked. */
function fakeDb() {
  const asked: string[] = [];
  const none = { data: [], error: null };
  const list = () => Object.assign(Promise.resolve(none), { order: () => Promise.resolve(none) });
  const query: Record<string, unknown> = { order: list, maybeSingle: () => Promise.resolve({ data: null, error: null }) };
  for (const m of ['select', 'eq', 'in']) query[m] = () => query;
  return { asked, db: { from: (t: string) => (asked.push(t), query) } as unknown as SupabaseClient<Database> };
}

const log = (over: Record<string, unknown>) => ({
  id: 'l1',
  name: 'Hip and core',
  status: 'completed',
  workoutId: null,
  blocks: [{ exercises: [{ exerciseId: 'squat', swappedFromExerciseId: null, plannedWorkoutExerciseId: 'we-1', sets: [] }] }],
  ...over,
});
const open = async (over: Record<string, unknown>, plannedWorkoutId: string | null = null) => {
  loadLog.mockResolvedValue({ log: log(over), clientId: 'c1', plannedWorkoutId, correctedAt: null, loggedBy: 'c1' });
  const { db, asked } = fakeDb();
  const page = await loadLogPage(db, { workspaceId: 'w', userId: 'coach' }, { clientId: 'c1', logId: 'l1', switchedTo: null });
  if (page.kind !== 'log') throw new Error(page.kind);
  return { page, asked };
};

beforeEach(() => loadLog.mockReset());

describe('loadLogPage', () => {
  it('compares a coach copy with the plan its exercises link to', async () => {
    expect((await open({})).asked).toContain('workout_exercises');
  });

  it('never compares a session of a workout shared without a day with that workout as it is now', async () => {
    const { page, asked } = await open({ anyTimeWorkoutId: 'item' });
    expect(asked).not.toContain('workout_exercises');
    expect(asked).not.toContain('workouts');
    expect(page.changes).toBeNull();
  });

  it('still compares one done on its planned day', async () => {
    expect((await open({ anyTimeWorkoutId: 'item', workoutId: 'copy' }, 'copy')).asked).toContain('workouts');
  });

  it('an open session from the Any time list leads to the shared workout\'s session page', async () => {
    expect((await open({ status: 'in_progress', anyTimeWorkoutId: 'item' })).page.plannedWorkoutId).toBe('item');
    expect((await open({ status: 'in_progress', anyTimeWorkoutId: 'item', workoutId: 'copy' }, 'copy')).page.plannedWorkoutId).toBe('copy');
    expect((await open({ status: 'in_progress' })).page.plannedWorkoutId).toBeNull();
  });
});
