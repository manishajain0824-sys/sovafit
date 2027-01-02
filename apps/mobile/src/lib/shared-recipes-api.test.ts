import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { message: string; code?: string } | null };
let answers: Record<string, Answer> = {};
let calls: { name: string; args?: unknown; filters: [string, unknown][] }[] = [];
let copies: [string, string][] = [];
let copyError: { message: string } | null = null;

function query(name: string, args?: unknown) {
  const call = { name, args, filters: [] as [string, unknown][] };
  calls.push(call);
  const keep = (column: string, value: unknown) => (call.filters.push([column, value]), chain);
  const chain = {
    select: () => chain,
    eq: keep,
    is: keep,
    in: keep,
    not: (column: string) => keep(column, 'not null'),
    order: () => chain,
    maybeSingle: () => chain,
    then: (done: (a: Answer) => unknown, fail?: (e: unknown) => unknown) => Promise.resolve(answers[name] ?? { data: null, error: null }).then(done, fail),
  };
  return chain;
}
vi.mock('./supabase', () => ({
  supabase: {
    from: (t: string) => query(t),
    rpc: (f: string, a: unknown) => query(f, a),
    storage: { from: () => ({ copy: (a: string, b: string) => (copies.push([a, b]), Promise.resolve({ error: copyError })) }) },
  },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'file-id' }));

const api = await import('./shared-recipes-api');

const numbers = { kcal: 520, protein_g: 42, carbs_g: 55, fat_g: 15, fiber_g: 0, sugar_g: 0, sat_fat_g: 0, sodium_mg: 0, micros: {} };
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', community_id: 'c', workspace_id: 'ws', author_id: 'alex', recipe_id: 'r1', post_id: 'p1', source_updated_at: 't', shared_at: 't', updated_at: 't',
  stop_reason: null, name: 'Chicken Burrito Bowl', description: null, how_to: 'Cook.', how_to_marks: [], categories: [], yield_servings: 4, cooked_weight_g: null,
  prep_minutes: null, cook_minutes: null, photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, ingredients: [],
  numbers: { total_grams: 1640, grams_per_serving: 410, unknown_nutrients: null, per_serving: numbers, per_100g: numbers },
  ...over,
});

beforeEach(() => {
  answers = {};
  calls = [];
  copies = [];
  copyError = null;
});

describe('shared recipes', () => {
  it('reads the community’s live shares with the sharer’s name, and which ones I saved', async () => {
    answers = {
      community_recipes: { data: [row(), row({ id: 'bad', name: 7 })], error: null },
      community_profiles: { data: [{ id: 'alex', first_name: 'Alex', last_name: 'P.' }], error: null },
      recipes: { data: [{ id: 'copy1', saved_from_share_id: 's1' }], error: null },
    };
    const got = await api.fetchSharedRecipes('c', 'me');
    expect(got.shares.map((s) => [s.id, s.authorName])).toEqual([['s1', 'Alex P.']]);
    expect(got.copies).toEqual({ s1: 'copy1' });
    expect(calls.find((c) => c.name === 'community_recipes')?.filters).toEqual([['community_id', 'c'], ['stopped_at', null]]);
    expect(calls.find((c) => c.name === 'recipes')?.filters).toEqual([['owner_id', 'me'], ['deleted_at', null], ['saved_from_share_id', 'not null']]);
  });

  it('says one share is gone when there is no live row for it', async () => {
    answers = { community_recipes: { data: null, error: null }, recipes: { data: [], error: null } };
    await expect(api.fetchSharedRecipe('s1', 'me')).resolves.toEqual({ share: null, copyId: null });
  });

  it('copies the photo to my own folder, then saves', async () => {
    answers = { save_community_recipe: { data: { recipe_id: 'mine1', version_id: 'v' }, error: null } };
    const share = { id: 's1', workspaceId: 'ws', photo: { path: 'ws/r1-x.webp', thumbPath: 'ws/r1-x-thumb.webp', width: 10, height: 10 } };
    await expect(api.saveSharedRecipe(share, 'new1')).resolves.toBe('mine1');
    expect(copies).toEqual([['ws/r1-x.webp', 'ws/new1-file-id.webp'], ['ws/r1-x-thumb.webp', 'ws/new1-file-id-thumb.webp']]);
    expect(calls.at(-1)).toMatchObject({ name: 'save_community_recipe', args: { p_share_id: 's1', p_new_id: 'new1', p_photo: { path: 'ws/new1-file-id.webp', thumb_path: 'ws/new1-file-id-thumb.webp' } } });
  });

  it('saves without a photo, and saves nothing when the photo could not be copied', async () => {
    answers = { save_community_recipe: { data: { recipe_id: 'mine1' }, error: null } };
    await api.saveSharedRecipe({ id: 's1', workspaceId: 'ws', photo: null }, 'new1');
    expect(calls.at(-1)?.args).toEqual({ p_share_id: 's1', p_new_id: 'new1' });
    calls = [];
    copyError = { message: 'nope' };
    await expect(api.saveSharedRecipe({ id: 's1', workspaceId: 'ws', photo: { path: 'a.jpg', thumbPath: 'b.jpg', width: 1, height: 1 } }, 'new2')).rejects.toMatchObject({ code: 'photo' });
    expect(calls).toEqual([]);
  });

  it('reports a shared recipe, and reads the name line of a saved copy', async () => {
    answers = { report_community_recipe: { data: 'x', error: null }, recipe_source_line: { data: 'Shared by Alex P.', error: null } };
    await api.reportSharedRecipe('s1', 'spam');
    expect(calls.at(-1)).toMatchObject({ name: 'report_community_recipe', args: { p_share: 's1', p_reason: 'spam' } });
    await expect(api.fetchSourceLine('r1')).resolves.toBe('Shared by Alex P.');
  });
});
