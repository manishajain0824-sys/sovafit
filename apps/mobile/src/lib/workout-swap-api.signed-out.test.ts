// fetchSwapLogs with nobody signed in (an expired session at a start with no signal): it must fail like any read
// that could not be made. It used to answer [] without asking, and that "the server has none" ended the Done note of
// a swap log, so the planned workout was offered again (review round 3 of the Done notes, 28 Dec 2026).
import { describe, expect, it, vi } from 'vitest';

const { asked } = vi.hoisted(() => ({ asked: { tables: [] as string[] } }));

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ myUserId: () => Promise.resolve(null) }));
vi.mock('./log-api', () => ({ fetchLog: () => Promise.resolve(null) }));
vi.mock('./workouts-api', () => ({ fetchMyCoachName: () => Promise.resolve(null), fetchWorkoutDetail: () => Promise.resolve(null) }));
vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => {
      asked.tables.push(table);
      throw new Error('the server must not be asked');
    },
  },
}));

import { fetchSwapLogs } from './workout-swap-api';

const W = '00000000-0000-4000-8000-000000000911';

describe('fetchSwapLogs with nobody signed in', () => {
  it('throws: an empty list would read as "the server has no such logs"', async () => {
    await expect(fetchSwapLogs([W])).rejects.toThrow('swap logs: not signed in');
    expect(asked.tables).toEqual([]);
  });

  it('answers [] only when there is nothing to ask about', async () => {
    await expect(fetchSwapLogs([])).resolves.toEqual([]);
    await expect(fetchSwapLogs(['not-an-id'])).resolves.toEqual([]);
    expect(asked.tables).toEqual([]);
  });
});
