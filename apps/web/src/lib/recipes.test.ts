import { beforeEach, describe, expect, it, vi } from 'vitest';

let names: { data: unknown; error: { message: string } | null };
let failing: string | null = null;
let memberRows: { user_id: string }[] = [];
const calls: { fn: string; args: Record<string, unknown> }[] = [];
const version = { id: 'v1', food_id: 'f1', name: 'Squash, summer, zucchini, raw', brand: null, kcal: 17, protein_g: 1, carbs_g: 3, fat_g: 0, fiber_g: 1, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] };
const recipeRow = { id: 'r1', name: 'Bowl', yield_servings: 1, cooked_weight_g: null, how_to: '', description: null, categories: [], prep_minutes: null, cook_minutes: null, photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, updated_at: '2026-12-30T00:00:00Z' };

function query(table: string) {
  const data = table === 'recipe_ingredients'
    ? [{ position: 0, serving_label: 'g', quantity: 100, food_version_id: 'v1', food_versions: { ...version, foods: { kind: 'ref', source_id: 'usda:169291' } } }]
    : table === 'workspace_members' ? memberRows : [];
  const answer = failing === table ? { data: null, error: { message: 'down' } } : { data, error: null };
  const q = {
    select: () => q,
    eq: () => q,
    is: () => q,
    in: () => q,
    order: () => q,
    maybeSingle: () => Promise.resolve({ data: recipeRow, error: null }),
    then: (done: (r: unknown) => unknown) => Promise.resolve(answer).then(done),
  };
  return q;
}
const supabase = {
  from: query,
  rpc: (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    return Promise.resolve(names);
  },
};
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { getRecipe } from './recipes';

describe('getRecipe ingredient names', () => {
  beforeEach(() => {
    calls.length = 0;
    names = { data: [{ version_id: 'v1', short_name: 'Zucchini', detail: 'raw, with skin' }], error: null };
  });

  it("asks for this workspace's short names and returns them by version id", async () => {
    const recipe = await getRecipe('ws', 'r1');
    expect(calls).toEqual([{ fn: 'recipe_food_names', args: { p_workspace_id: 'ws', p_version_ids: ['v1'] } }]);
    expect(recipe?.foodNames).toEqual({ v1: { shortName: 'Zucchini', detail: 'raw, with skin' } });
  });

  it('still opens the recipe when the names cannot be read', async () => {
    names = { data: null, error: { message: 'down' } };
    const recipe = await getRecipe('ws', 'r1');
    expect(recipe?.ingredients).toHaveLength(1);
    expect(recipe?.foodNames).toEqual({});
  });
});

describe('getRecipe sharing information', () => {
  beforeEach(() => {
    names = { data: [], error: null };
    memberRows = [{ user_id: 'c1' }];
    failing = null;
  });

  it.each(['recipe_shares', 'workspace_members', 'profiles'])('fails instead of showing a partial list when %s cannot be read', async (table) => {
    failing = table;
    await expect(getRecipe('ws', 'r1')).rejects.toThrow('Could not load who has the recipe');
  });
});
