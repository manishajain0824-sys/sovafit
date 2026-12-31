import { beforeEach, describe, expect, it, vi } from 'vitest';

// The reads and writes of recipes on a list, against a fake Supabase that records each query.
const db = vi.hoisted(() => {
  const calls: unknown[][] = [];
  const answers: Record<string, unknown[]> = {};
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'in', 'is', 'eq', 'order', 'limit', 'delete']) q[m] = (...args: unknown[]) => (calls.push([table, m, ...args]), q);
    q.then = (done: (r: unknown) => unknown) => done({ data: answers[table] ?? [], error: null });
    return q;
  };
  return { calls, answers, supabase: { from: query, rpc: vi.fn() } };
});
vi.mock('./supabase', () => ({ supabase: db.supabase }));
vi.mock('./food-items-api', () => ({ FoodCallError: class extends Error { constructor(public code: string | null) { super('x'); } } }));
vi.mock('./meal-plan-api', () => ({ fetchPlanData: vi.fn() }));

const { fetchListRecipes, removeListRecipe, setListRecipe } = await import('./shopping-api');

beforeEach(() => {
  db.calls.length = 0;
  for (const k of Object.keys(db.answers)) delete db.answers[k];
  db.supabase.rpc.mockReset().mockResolvedValue({ error: null });
});

describe('recipes on a list', () => {
  it('reads each list’s recipes with their current version and ingredients, plan or no plan', async () => {
    db.answers.shopping_list_recipes = [{ list_id: 'l1', recipe_id: 'r1', servings: '6.00' }];
    db.answers.recipes = [{ id: 'r1', name: 'Breakfast Sandwich', current_version_id: 'v1', yield_servings: 2, current: { kcal: 280, yield_servings: 2 } }];
    db.answers.recipe_versions = [{ id: 'v1', recipe_id: 'r1', total_grams: 600, yield_servings: 2, kcal: 280 }];
    db.answers.recipe_ingredients = [{ recipe_id: 'r1', name: 'Eggs', grams: 200, serving_label: 'g' }];
    const got = await fetchListRecipes(['l1']);
    expect(got.entries).toEqual([{ listId: 'l1', recipeId: 'r1', servings: 6 }]);
    expect(got.book).toEqual([{ recipeId: 'r1', versionId: 'v1', name: 'Breakfast Sandwich' }]);
    expect(got.versions.v1?.ingredients).toEqual([{ name: 'Eggs', grams: 200, servingLabel: 'g' }]);
    expect(db.calls).toContainEqual(['recipes', 'is', 'deleted_at', null]);
  });
  it('asks for nothing without lists', async () => {
    expect(await fetchListRecipes([])).toEqual({ entries: [], book: [], versions: {} });
    expect(db.calls).toEqual([]);
  });
  it('adds or replaces with one call that also unticks the lines it changes', async () => {
    await setListRecipe('l1', 'r1', 6, ['g:eggs']);
    expect(db.supabase.rpc).toHaveBeenCalledWith('set_shopping_recipe', { p_list: 'l1', p_recipe: 'r1', p_servings: 6, p_untick: ['g:eggs'] });
  });
  it('passes a refusal on', async () => {
    db.supabase.rpc.mockResolvedValue({ error: { code: '54000', message: 'full' } });
    await expect(setListRecipe('l1', 'r1', 6, [])).rejects.toMatchObject({ code: '54000' });
  });
  it('removes one recipe from one list', async () => {
    await removeListRecipe('l1', 'r1');
    expect(db.calls).toEqual([
      ['shopping_list_recipes', 'delete'],
      ['shopping_list_recipes', 'eq', 'list_id', 'l1'],
      ['shopping_list_recipes', 'eq', 'recipe_id', 'r1'],
    ]);
  });
});
