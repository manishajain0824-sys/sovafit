import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted((): { rows: Record<string, unknown>; failing: Set<string> } => ({ rows: {}, failing: new Set<string>() }));
vi.mock('./supabase', () => {
  // Every query is a chain that ends by being awaited: the table decides the answer.
  const query = (table: string) => {
    const chain: unknown = new Proxy(
      {},
      {
        get: (_t, key) =>
          key === 'then'
            ? (done: (r: unknown) => void) => done(db.failing.has(table) ? { data: null, error: { message: 'no' } } : { data: db.rows[table] ?? [], error: null })
            : () => chain,
      },
    );
    return chain;
  };
  return { supabase: { from: query } };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('./compress-photo', () => ({ compressRecipePhoto: vi.fn(), PhotoError: class extends Error {} }));
vi.mock('./food-items-api', () => ({ FoodCallError: class extends Error {} }));

import { fetchShareTimes } from './recipes-api';

beforeEach(() => {
  db.failing = new Set();
  db.rows = {
    recipes: [{ id: 'r1', audience: 'picked', shared_all_at: null }],
    recipe_shares: [{ recipe_id: 'r1', created_at: '2026-12-05T00:00:00Z' }],
    coach_meals: [{ id: 'm1', audience: 'all', shared_all_at: '2026-12-09T00:00:00Z' }],
    coach_meal_shares: [],
    workspace_members: { created_at: '2026-12-01T00:00:00Z' },
  };
});

describe('fetchShareTimes (the "new recipes" bell)', () => {
  it('counts recipes and Meals, newest first', async () => {
    expect(await fetchShareTimes('u', 'w')).toEqual(['2026-12-09T00:00:00Z', '2026-12-05T00:00:00Z']);
  });

  it.each(['coach_meals', 'coach_meal_shares'])('recipes still ring when %s cannot be read', async (table) => {
    db.failing.add(table);
    expect(await fetchShareTimes('u', 'w')).toEqual(['2026-12-05T00:00:00Z']);
  });

  it('fails when the recipes cannot be read', async () => {
    db.failing.add('recipes');
    await expect(fetchShareTimes('u', 'w')).rejects.toBeTruthy();
  });
});
