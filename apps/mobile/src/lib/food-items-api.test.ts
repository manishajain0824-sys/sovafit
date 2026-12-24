import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';

const calls: string[] = [];
let rpcError: { code?: string; message: string } | null = null;
let lastArgs: Record<string, unknown> = {};
vi.mock('expo-crypto', () => ({ randomUUID: () => 'new-meal' }));
vi.mock('./supabase', () => ({
  supabase: {
    from: () => {
      throw new Error('no direct table writes');
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push(`rpc ${name}`);
      lastArgs = args;
      return Promise.resolve({ error: rpcError, data: null });
    },
  },
}));

const { FoodCallError, addFoodToMeal, isRefused, loggedFoodsFrom, recentFoodsFrom } = await import('./food-items-api');
const { LOGGED_ITEMS_SELECT, RECENT_FOODS_SELECT } = await import('./food-queries');
const item = { versionId: 'v', servingLabel: 'g', quantity: 100 };
const fresh = { workspaceId: 'ws', eatenAt: '2026-12-12T12:00:00.000Z', eatenOn: '2026-12-12' as IsoDate };

beforeEach(() => {
  calls.length = 0;
  rpcError = null;
  lastArgs = {};
});

describe('addFoodToMeal', () => {
  it('adds to an existing meal without making one', async () => {
    expect(await addFoodToMeal({ mealId: 'm1' }, item)).toBe('m1');
    expect(calls).toEqual(['rpc add_meal_items']);
  });
  it('makes the meal and the item in one call', async () => {
    expect(await addFoodToMeal(fresh, item)).toBe('new-meal');
    expect(calls).toEqual(['rpc add_food_to_new_meal']);
    expect(lastArgs).toMatchObject({ p_meal_id: 'new-meal', p_workspace_id: 'ws', p_eaten_on: '2026-12-12' });
  });
  it('needs no cleanup when the item is refused (the server rolls the meal back)', async () => {
    rpcError = { code: '54000', message: 'too many' };
    await expect(addFoodToMeal(fresh, item)).rejects.toMatchObject({ code: '54000' });
    expect(calls).toEqual(['rpc add_food_to_new_meal']);
  });
  it('reports a refusal on an existing meal', async () => {
    rpcError = { code: '42501', message: 'no' };
    await expect(addFoodToMeal({ mealId: 'm1' }, item)).rejects.toBeInstanceOf(FoodCallError);
    expect(calls).toEqual(['rpc add_meal_items']);
  });
  it('sends the key with the item, to either call, only when there is one', async () => {
    await addFoodToMeal({ mealId: 'm1' }, { ...item, key: 'k-1' });
    expect(lastArgs.p_items).toEqual([{ food_version_id: 'v', serving_label: 'g', quantity: 100, client_key: 'k-1' }]);
    await addFoodToMeal(fresh, { ...item, key: 'k-2' });
    expect(lastArgs.p_items).toEqual([{ food_version_id: 'v', serving_label: 'g', quantity: 100, client_key: 'k-2' }]);
    await addFoodToMeal({ mealId: 'm1' }, item);
    expect(lastArgs.p_items).toEqual([{ food_version_id: 'v', serving_label: 'g', quantity: 100 }]);
  });
  it('sends a recipe version as recipe_version_id (N2 PR7)', async () => {
    await addFoodToMeal({ mealId: 'm1' }, { versionId: 'rv', servingLabel: '1 serving', quantity: 1.5, recipe: true, key: 'k-3' });
    expect(lastArgs.p_items).toEqual([{ recipe_version_id: 'rv', serving_label: '1 serving', quantity: 1.5, client_key: 'k-3' }]);
  });
  it('reads the last serving and amount of Recents', () => {
    expect(RECENT_FOODS_SELECT).toContain('serving_label, quantity');
  });
  it('adds several foods in one call, each with its own key', async () => {
    await addFoodToMeal({ mealId: 'm1' }, [{ ...item, key: 'a' }, { versionId: 'w', servingLabel: 'medium', quantity: 1, key: 'b' }]);
    expect(calls).toEqual(['rpc add_meal_items']);
    expect(lastArgs.p_items).toEqual([
      { food_version_id: 'v', serving_label: 'g', quantity: 100, client_key: 'a' },
      { food_version_id: 'w', serving_label: 'medium', quantity: 1, client_key: 'b' },
    ]);
    await addFoodToMeal(fresh, [item, item]);
    expect((lastArgs.p_items as unknown[]).length).toBe(2);
  });
  it('reports a refusal making the meal', async () => {
    rpcError = { code: '42501', message: 'no' };
    await expect(addFoodToMeal(fresh, item)).rejects.toMatchObject({ code: '42501' });
  });
});

describe('recentFoodsFrom (Recents show the food as it is now)', () => {
  const ver = (id: string, kcal: number, foodId = 'f1') =>
    ({ id, food_id: foodId, name: 'Oats', brand: null, kcal, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] }) as Record<string, unknown>;
  const row = (oldV: number, curV: number, deletedAt: string | null = null, foodId = 'f1') => ({
    serving_label: 'g', quantity: '50',
    food_versions: { ...ver(`old${oldV}`, oldV, foodId), foods: { kind: 'custom' as const, source_id: null, deleted_at: deletedAt, food_versions: ver(`cur${curV}`, curV, foodId) } },
  });
  it('re-logs an edited food at its current version, with the last serving and amount', () => {
    const [f] = recentFoodsFrom([row(100, 380)] as never);
    expect(f?.versionId).toBe('cur380');
    expect(f?.snapshot.per100g.kcal).toBe(380);
    expect(f?.last).toEqual({ servingLabel: 'g', quantity: 50 });
  });
  it('leaves deleted foods out', () => {
    expect(recentFoodsFrom([row(100, 100, '2026-12-01T00:00:00Z')] as never)).toEqual([]);
  });
  it('lists each food once and stops at 20', () => {
    expect(recentFoodsFrom([row(1, 2), row(3, 4)] as never)).toHaveLength(1);
    expect(recentFoodsFrom(Array.from({ length: 30 }, (_, i) => row(1, 2, null, `f${i}`)) as never)).toHaveLength(20);
  });
});

describe('loggedFoodsFrom (Recent & frequent foods and Meals you logged)', () => {
  const row = (id: string, foodId: string, opts: { deleted?: boolean; meal?: unknown } = {}) => ({
    id,
    meal_id: 'm1',
    position: 0,
    name: `Logged ${foodId}`,
    serving_label: 'g',
    quantity: '40',
    kcal: '150',
    protein_g: '5.3',
    carbs_g: '27',
    fat_g: '2.6',
    food_version_id: `old-${foodId}`,
    meals: opts.meal === undefined ? { eaten_at: '2026-12-16T08:00:00Z', eaten_on: '2026-12-16', meal_type: 'lunch' } : opts.meal,
    food_versions: { food_id: foodId, foods: { deleted_at: opts.deleted ? '2026-12-17T00:00:00Z' : null } },
  });
  it('reads each item with its meal time, numbers and the version it was logged at', () => {
    expect(loggedFoodsFrom([row('i1', 'f1')] as never)).toEqual([
      { id: 'i1', versionId: 'old-f1', mealId: 'm1', position: 0, foodId: 'f1', name: 'Logged f1', servingLabel: 'g', quantity: 40, kcal: 150, protein: 5.3, carbs: 27, fat: 2.6, eatenOn: '2026-12-16', eatenAt: '2026-12-16T08:00:00Z', mealType: 'lunch' },
    ]);
  });
  it('reads when each was logged, not only when the meal was eaten (a removed row comes back by it)', () => {
    expect(LOGGED_ITEMS_SELECT).toMatch(/food_version_id, created_at,/);
    expect(loggedFoodsFrom([{ ...row('i1', 'f1'), created_at: '2026-12-24T12:55:00Z' }] as never)[0].loggedAt).toBe('2026-12-24T12:55:00Z');
  });
  it('leaves out deleted foods and items without a meal', () => {
    expect(loggedFoodsFrom([row('i1', 'f1', { deleted: true }), row('i2', 'f2', { meal: null })] as never)).toEqual([]);
  });
  it('reads the meal time with the items, and no version numbers (up to 400 rows per open)', () => {
    expect(LOGGED_ITEMS_SELECT).toContain('meals!meal_items_meal_id_fkey(eaten_at, eaten_on, meal_type)');
    expect(LOGGED_ITEMS_SELECT).not.toContain('micros');
    expect(LOGGED_ITEMS_SELECT).not.toContain('servings');
  });
});

describe('isRefused (the server said no, so nothing was saved)', () => {
  it('only with an error code of the server, never for a lost connection or an unknown failure', () => {
    expect([new FoodCallError('42501', false), new FoodCallError('54000', false), new FoodCallError('PT429', false)].map(isRefused)).toEqual([true, true, true]);
    expect([new FoodCallError('', true), new FoodCallError('504', true, false), new FoodCallError(null, false), new FoodCallError('', false), new Error('x')].map(isRefused)).toEqual([false, false, false, false, false]);
  });
});
