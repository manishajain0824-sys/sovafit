import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { message: string; code?: string } | null };
let answers: Record<string, Answer> = {};
let calls: { name: string; args?: unknown; filters: [string, unknown][] }[] = [];

function query(name: string, args?: unknown) {
  const call = { name, args, filters: [] as [string, unknown][] };
  calls.push(call);
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    is: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    limit: () => chain,
    maybeSingle: () => chain,
    then: (done: (a: Answer) => unknown, fail?: (e: unknown) => unknown) => Promise.resolve(answers[name] ?? { data: null, error: null }).then(done, fail),
  };
  return chain;
}
vi.mock('./supabase', () => ({ supabase: { from: (t: string) => query(t), rpc: (f: string, a: unknown) => query(f, a) } }));

const { fetchIsShared, fetchRecipeShare, removeRecipeWords, shareRecipe, stopSharedRecipe, updateSharedRecipe, RecipeShareError } = await import('./community-recipes-api');

beforeEach(() => {
  answers = {};
  calls = [];
});

describe('community recipe calls', () => {
  it('reads my copy flag, my own shares of the recipe and whether sharing again is blocked', async () => {
    answers = {
      recipes: { data: { is_saved_copy: false }, error: null },
      community_recipes: { data: [{ id: 's1', stop_reason: 'coach', source_updated_at: 'a', shared_at: 'b' }], error: null },
      community_recipe_reshare_blocked: { data: true, error: null },
    };
    await expect(fetchRecipeShare('me', 'r1')).resolves.toEqual({
      isSavedCopy: false,
      reshareBlocked: true,
      shares: [{ id: 's1', stopReason: 'coach', sourceUpdatedAt: 'a', sharedAt: 'b' }],
    });
    expect(calls.find((c) => c.name === 'community_recipes')!.filters).toEqual([['recipe_id', 'r1'], ['author_id', 'me']]);
    expect(calls.find((c) => c.name === 'community_recipe_reshare_blocked')!.args).toEqual({ p_recipe: 'r1' });
  });

  it('a failed read is an error, not "not shared"', async () => {
    answers = { community_recipes: { data: null, error: { message: 'TypeError: Network request failed' } } };
    await expect(fetchRecipeShare('me', 'r1')).rejects.toMatchObject({ noSignal: true });
  });

  it('shares with the post id and words; update and stop take the share id', async () => {
    await shareRecipe('r1', 'p1', '  Lunch  ');
    await updateSharedRecipe('s1');
    await stopSharedRecipe('s1');
    expect(calls.map((c) => [c.name, c.args])).toEqual([
      ['share_community_recipe', { p_recipe: 'r1', p_post_id: 'p1', p_body: 'Lunch' }],
      ['update_community_recipe', { p_id: 's1' }],
      ['stop_community_recipe', { p_id: 's1' }],
    ]);
  });

  it('a refusal carries the database’s word for it', async () => {
    answers = { share_community_recipe: { data: null, error: { message: 'share_limit', code: 'PT429' } } };
    const e = await shareRecipe('r1', 'p1', '').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RecipeShareError);
    expect(e).toMatchObject({ code: 'share_limit', noSignal: false });
  });

  it('the remove question says a shared recipe also stops being shared (drawing 18)', async () => {
    answers = { community_recipes: { data: [{ id: 's1' }], error: null } };
    await expect(removeRecipeWords(true, 'me', 'r1')).resolves.toBe('Meals you already logged keep their numbers. It also stops being shared. Copies others saved stay with them.');
    // Not switched on: nothing is read. Not readable: the words as before.
    calls = [];
    await expect(removeRecipeWords(false, 'me', 'r1')).resolves.toBe('Meals you already logged keep their numbers.');
    expect(calls).toEqual([]);
    answers = { community_recipes: { data: null, error: { message: 'x' } } };
    await expect(removeRecipeWords(true, 'me', 'r1')).resolves.toBe('Meals you already logged keep their numbers.');
  });

  it('knows whether a recipe of mine is shared now', async () => {
    answers = { community_recipes: { data: [{ id: 's1' }], error: null } };
    await expect(fetchIsShared('me', 'r1')).resolves.toBe(true);
    expect(calls[0].filters).toEqual([['recipe_id', 'r1'], ['author_id', 'me'], ['stopped_at', null]]);
    answers = { community_recipes: { data: [], error: null } };
    await expect(fetchIsShared('me', 'r1')).resolves.toBe(false);
  });
});
