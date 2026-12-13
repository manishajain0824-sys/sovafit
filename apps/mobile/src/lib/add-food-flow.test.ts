import { describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { addFoodToDay } from './add-food-flow';

const day = '2026-12-12' as IsoDate;
const item = { versionId: 'v', servingLabel: 'g', quantity: 100 };
const noon = new Date(2026, 11, 12, 12, 40);
const at = (h: number, m = 0) => new Date(2026, 11, 12, h, m).toISOString();

function deps(refs: { id: string; eatenAt: string; hasItems: boolean }[]) {
  const add = vi.fn((target: unknown, newItem: unknown) => Promise.resolve(target === newItem ? 'meal-y' : 'meal-x'));
  return { add, d: { workspaceId: 'ws', mealRefs: () => Promise.resolve(refs), add } };
}

describe('addFoodToDay', () => {
  it('joins an existing Lunch that holds items', async () => {
    const { add, d } = deps([{ id: 'm1', eatenAt: at(12, 30), hasItems: true }]);
    await addFoodToDay(d, 'Lunch', day, item, noon);
    expect(add).toHaveBeenCalledWith({ mealId: 'm1' }, item);
  });
  it('never joins a photo or typed meal (no items)', async () => {
    const { add, d } = deps([{ id: 'm1', eatenAt: at(12, 30), hasItems: false }]);
    await addFoodToDay(d, 'Lunch', day, item, noon);
    expect(add.mock.calls[0]?.[0]).toMatchObject({ workspaceId: 'ws', eatenOn: day });
  });
  it('makes a new meal at now for the meal the clock is in', async () => {
    const { add, d } = deps([]);
    await addFoodToDay(d, 'Lunch', day, item, noon);
    expect(add.mock.calls[0]?.[0]).toMatchObject({ eatenAt: noon.toISOString() });
  });
  it('makes a Breakfast at the usual time when it is already lunchtime', async () => {
    const { add, d } = deps([]);
    await addFoodToDay(d, 'Breakfast', day, item, noon);
    expect(add.mock.calls[0]?.[0]).toMatchObject({ eatenAt: at(8) });
  });
  it('passes a refused add on', async () => {
    const d = { workspaceId: 'ws', mealRefs: () => Promise.resolve([]), add: () => Promise.reject(new Error('x')) };
    await expect(addFoodToDay(d, 'Snack', day, item, noon)).rejects.toThrow('x');
  });
});
