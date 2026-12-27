// fetchAnyWorkout counts shared (undated) workouts too: no date in its query. fetchAnyTimeItems reads only the client's
// own, still-shared ones, newest first.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { calls } = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]> }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('u1') }));
vi.mock('./supabase', () => {
  const chain = (table: string) => {
    calls.push(['from', table]);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'in', 'gte', 'lte', 'gt', 'order', 'limit']) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return q;
  };
  return { supabase: { from: chain } };
});

import { fetchAnyTimeItems, fetchAnyWorkout } from './workouts-api';

beforeEach(() => {
  calls.length = 0;
});

describe('any-time reads', () => {
  it('fetchAnyWorkout has no date filter, so an undated shared workout counts', async () => {
    await fetchAnyWorkout();
    expect(calls.map((c) => c[0])).toEqual(['from', 'select', 'eq', 'limit']);
  });
  it('fetchAnyTimeItems: own, shared, not taken back, newest shared first', async () => {
    await expect(fetchAnyTimeItems()).resolves.toEqual([]);
    expect(calls).toContainEqual(['eq', 'client_id', 'u1']);
    expect(calls).toContainEqual(['eq', 'any_time', true]);
    expect(calls).toContainEqual(['is', 'taken_back_at', null]);
    expect(calls).toContainEqual(['order', 'created_at', { ascending: false }]);
  });
});
