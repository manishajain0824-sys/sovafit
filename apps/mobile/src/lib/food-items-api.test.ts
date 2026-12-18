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

const { FoodCallError, addFoodToMeal } = await import('./food-items-api');
const { RECENT_FOODS_SELECT } = await import('./food-queries');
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
  it('reports a refusal making the meal', async () => {
    rpcError = { code: '42501', message: 'no' };
    await expect(addFoodToMeal(fresh, item)).rejects.toMatchObject({ code: '42501' });
  });
});
