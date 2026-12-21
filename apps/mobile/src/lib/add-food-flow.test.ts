import { describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { addFoodToDay, addFoodToDayWithRetry } from './add-food-flow';
import { setEditMeal } from './food-target';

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
  it('adds to the meal being edited, even when another meal of that type holds items', async () => {
    setEditMeal({ mealId: 'edited', day, meal: 'Lunch' });
    const { add, d } = deps([{ id: 'm1', eatenAt: at(12, 30), hasItems: true }]);
    await addFoodToDay(d, 'Lunch', day, item, noon);
    setEditMeal(null);
    expect(add).toHaveBeenCalledWith({ mealId: 'edited' }, item);
  });
  it('ignores the meal being edited for another day or meal type', async () => {
    setEditMeal({ mealId: 'edited', day, meal: 'Lunch' });
    const { add, d } = deps([]);
    await addFoodToDay(d, 'Dinner', day, item, noon);
    await addFoodToDay(d, 'Lunch', '2026-12-11' as IsoDate, item, noon);
    setEditMeal(null);
    for (const c of add.mock.calls) expect(c[0]).toMatchObject({ workspaceId: 'ws' });
  });
  it('passes a refused add on', async () => {
    const d = { workspaceId: 'ws', mealRefs: () => Promise.resolve([]), add: () => Promise.reject(new Error('x')) };
    await expect(addFoodToDay(d, 'Snack', day, item, noon)).rejects.toThrow('x');
  });
});

describe('addFoodToDayWithRetry', () => {
  const keyed = { ...item, key: 'k1' };
  const wait = vi.fn(() => Promise.resolve());
  const flaky = (failures: number, err: Error) => {
    let n = 0;
    const add = vi.fn((...args: unknown[]) => (args.length > 0 && n++ < failures ? Promise.reject(err) : Promise.resolve('meal-x')));
    return { add, d: { workspaceId: 'ws', mealRefs: () => Promise.resolve([]), add } };
  };
  it('tries again once after a dropped connection, with the same key', async () => {
    const { add, d } = flaky(1, new Error('offline'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => true, wait })).resolves.toBe('meal-x');
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[0]?.[1]).toBe(keyed);
    expect(add.mock.calls[1]?.[1]).toBe(keyed);
    expect(wait).toHaveBeenCalledWith(1500);
  });
  it('gives up after the second failure', async () => {
    const { add, d } = flaky(2, new Error('offline'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => true, wait })).rejects.toThrow('offline');
    expect(add).toHaveBeenCalledTimes(2);
  });
  it('does not retry a refusal', async () => {
    const { add, d } = flaky(1, new Error('refused'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => false, wait })).rejects.toThrow('refused');
    expect(add).toHaveBeenCalledTimes(1);
  });
});
