import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';

const calls: string[] = [];
let insertError: { code: string; message: string } | null = null;
let rpcError: { code?: string; message: string } | null = null;
vi.mock('expo-crypto', () => ({ randomUUID: () => 'new-meal' }));
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      insert: () => {
        calls.push('insert meal');
        return Promise.resolve({ error: insertError });
      },
      delete: () => ({
        eq: (_c: string, id: string) => {
          calls.push(`delete ${id}`);
          return Promise.resolve({ error: null });
        },
      }),
    }),
    rpc: (name: string) => {
      calls.push(`rpc ${name}`);
      return Promise.resolve({ error: rpcError, data: null });
    },
  },
}));

const { FoodCallError, addFoodToMeal } = await import('./food-items-api');
const item = { versionId: 'v', servingLabel: 'g', quantity: 100 };
const fresh = { workspaceId: 'ws', eatenAt: '2026-12-12T12:00:00.000Z', eatenOn: '2026-12-12' as IsoDate };

beforeEach(() => {
  calls.length = 0;
  insertError = null;
  rpcError = null;
});

describe('addFoodToMeal', () => {
  it('adds to an existing meal without making one', async () => {
    expect(await addFoodToMeal({ mealId: 'm1' }, item)).toBe('m1');
    expect(calls).toEqual(['rpc add_meal_items']);
  });
  it('makes the meal, then the item', async () => {
    expect(await addFoodToMeal(fresh, item)).toBe('new-meal');
    expect(calls).toEqual(['insert meal', 'rpc add_meal_items']);
  });
  it('removes the meal it made when the item is refused', async () => {
    rpcError = { code: '54000', message: 'too many' };
    await expect(addFoodToMeal(fresh, item)).rejects.toMatchObject({ code: '54000' });
    expect(calls).toEqual(['insert meal', 'rpc add_meal_items', 'delete new-meal']);
  });
  it('never removes a meal it did not make', async () => {
    rpcError = { code: '42501', message: 'no' };
    await expect(addFoodToMeal({ mealId: 'm1' }, item)).rejects.toBeInstanceOf(FoodCallError);
    expect(calls).toEqual(['rpc add_meal_items']);
  });
  it('stops when the meal cannot be made', async () => {
    insertError = { code: '42501', message: 'no' };
    await expect(addFoodToMeal(fresh, item)).rejects.toMatchObject({ code: '42501' });
    expect(calls).toEqual(['insert meal']);
  });
});
