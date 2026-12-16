import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let favRows: unknown[] = [];
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => {
      const q: Record<string, unknown> = {
        select: (c: string) => (calls.push(`${table} select ${c.slice(0, 20)}`), q),
        eq: (k: string, v: unknown) => (calls.push(`eq ${k}=${String(v)}`), q),
        order: () => q,
        limit: () => Promise.resolve({ data: favRows, error: null }),
        single: () => Promise.resolve({ data: { food_id: 'food-1' }, error: null }),
        maybeSingle: () => Promise.resolve({ data: { serving_label: '1 bowl', quantity: '1.50' }, error: null }),
        upsert: (row: unknown) => (calls.push(`upsert ${JSON.stringify(row)}`), Promise.resolve({ error: null })),
        delete: () => (calls.push('delete'), q),
        then: (r: (v: unknown) => unknown) => r({ error: null }),
      };
      return q;
    },
  },
}));

const { fetchFavouriteFoods, fetchFavouriteOf, saveFavourite, removeFavourite } = await import('./food-items-api');
const version = { id: 'v1', food_id: 'food-1', name: 'Oats', brand: null, kcal: 380, protein_g: 13, carbs_g: 67, fat_g: 7, fiber_g: 10, sugar_g: 1, sat_fat_g: 1, sodium_mg: 2, micros: {}, servings: [{ label: '1 bowl', grams: 40 }] };

beforeEach(() => {
  calls.length = 0;
  favRows = [];
});

describe('favourites', () => {
  it('lists foods at their saved serving, leaving out deleted foods', async () => {
    favRows = [
      { serving_label: '1 bowl', quantity: '1.50', foods: { kind: 'usda', source_id: '1', deleted_at: null, food_versions: version } },
      { serving_label: '1 bowl', quantity: '1.00', foods: { kind: 'custom', source_id: null, deleted_at: '2026-12-01', food_versions: version } },
      { serving_label: '1 bowl', quantity: '1.00', foods: null },
    ];
    const out = await fetchFavouriteFoods('me');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ versionId: 'v1', last: { servingLabel: '1 bowl', quantity: 1.5 } });
  });
  it('saves by the food behind the version, for me only', async () => {
    await saveFavourite('me', 'v1', '1 bowl', 2);
    expect(calls).toContain('upsert {"user_id":"me","food_id":"food-1","serving_label":"1 bowl","quantity":2}');
  });
  it('removes only my row for that food', async () => {
    await removeFavourite('me', 'v1');
    expect(calls).toEqual(expect.arrayContaining(['delete', 'eq user_id=me', 'eq food_id=food-1']));
  });
  it('reads the saved serving of a food', async () => {
    expect(await fetchFavouriteOf('me', 'v1')).toEqual({ servingLabel: '1 bowl', quantity: 1.5 });
  });
});
