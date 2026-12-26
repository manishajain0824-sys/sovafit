// Saving the same entry id twice (the reply to the first Save was lost) ends as one row, and counts as saved.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, failWith } = vi.hoisted(() => ({ rows: new Map<string, { value: number }>(), failWith: { update: null as string | null, insert: null as string | null } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'fresh-uuid' }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('me') }));
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      update: (patch: { value: number }) => ({
        eq: (_c: string, id: string) => ({
          select: () => {
            if (failWith.update) return Promise.resolve({ data: null, error: { message: failWith.update } });
            const row = rows.get(id);
            if (row) row.value = patch.value;
            return Promise.resolve({ data: row ? [{ id }] : [], error: null });
          },
        }),
      }),
      insert: (row: { id: string; value: number }) => {
        if (failWith.insert) return Promise.resolve({ error: { message: failWith.insert } });
        rows.set(row.id, { value: row.value });
        return Promise.resolve({ error: null });
      },
    }),
  },
}));

const { saveMyMetric } = await import('./metrics-api');
const base = { workspaceId: 'w', metricKey: 'weight_kg' as const, measuredOn: '2026-12-24' as never };

beforeEach(() => {
  rows.clear();
  failWith.update = null;
  failWith.insert = null;
});

describe('saveMyMetric with a repeated id', () => {
  it('ends as one row when the same id is saved twice', async () => {
    expect(await saveMyMetric({ ...base, value: 70, id: 'a' })).toBe('a');
    expect(await saveMyMetric({ ...base, value: 71, id: 'a' })).toBe('a');
    expect(rows.size).toBe(1);
    expect(rows.get('a')?.value).toBe(71);
  });
  it('still shows today\'s error on a real failure', async () => {
    failWith.insert = 'boom';
    await expect(saveMyMetric({ ...base, value: 70, id: 'a' })).rejects.toThrow();
    expect(rows.size).toBe(0);
  });
});
