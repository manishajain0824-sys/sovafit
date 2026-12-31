import { describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { addFoodToDay, addFoodToDayWithRetry, sendFoodAdd, type FoodAdd } from './add-food-flow';
import type { AddTarget } from './food-items-api';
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
    await addFoodToDay(d, 'Lunch', '2026-12-11', item, noon);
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
  let ids = 0;
  const newId = () => `new-${++ids}`;
  it('sends the retry to the very meal the first try named, while that meal cannot be read yet', async () => {
    const { add, d } = flaky(1, new Error('offline'));
    await addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => true, newId, wait });
    expect(add.mock.calls[0]?.[0]).toMatchObject({ newMealId: 'new-1' });
    expect(add.mock.calls[1]?.[0]).toEqual(add.mock.calls[0]?.[0]);
  });
  it('tries again once after a dropped connection, with the same key', async () => {
    const { add, d } = flaky(1, new Error('offline'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => true, newId, wait })).resolves.toBe('meal-x');
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[0]?.[1]).toBe(keyed);
    expect(add.mock.calls[1]?.[1]).toBe(keyed);
    expect(wait).toHaveBeenCalledWith(1500);
  });
  it('gives up after the second failure', async () => {
    const { add, d } = flaky(2, new Error('offline'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => true, newId, wait })).rejects.toThrow('offline');
    expect(add).toHaveBeenCalledTimes(2);
  });
  it('does not retry a refusal', async () => {
    const { add, d } = flaky(1, new Error('refused'));
    await expect(addFoodToDayWithRetry(d, 'Lunch', day, keyed, { isTransient: () => false, newId, wait })).rejects.toThrow('refused');
    expect(add).toHaveBeenCalledTimes(1);
  });
});

// The database as it is: a key is known only within its meal, and a new meal sent again with its id is the same meal.
describe('sendFoodAdd: Try again puts the food in the day once', () => {
  type Meal = { id: string; day: string; eatenAt: string; keys: string[] };
  function server(meals: Meal[] = []) {
    let answers: ('ok' | 'lost' | 'down')[] = [];
    let ids = 0;
    const put = (to: AddTarget, key: string) => {
      const id = 'mealId' in to ? to.mealId : (to.newMealId ?? 'no-id');
      let m = meals.find((x) => x.id === id);
      if (!m && 'mealId' in to) throw new Error('gone');
      if (!m && !('mealId' in to)) meals.push((m = { id, day: to.eatenOn, eatenAt: to.eatenAt, keys: [] }));
      if (m && !m.keys.includes(key)) m.keys.push(key);
      return id;
    };
    const deps = {
      workspaceId: 'ws',
      mealRefs: vi.fn((d: string) => Promise.resolve(meals.filter((m) => m.day === d).map((m) => ({ id: m.id, eatenAt: m.eatenAt, hasItems: true })))),
      add: (to: AddTarget, it: unknown) => {
        const a = answers.shift() ?? 'ok';
        if (a === 'down') return Promise.reject(new Error('offline'));
        return Promise.resolve().then(() => {
          const id = put(to, (it as { key: string }).key);
          if (a === 'lost') throw new Error('offline');
          return id;
        });
      },
      isTransient: (e: unknown) => (e as Error).message === 'offline',
      isGone: (e: unknown) => (e as Error).message === 'gone',
      newId: () => `new-${++ids}`,
      wait: () => Promise.resolve(),
    };
    return { meals, deps, next: (...a: typeof answers) => (answers = a), count: () => meals.flatMap((m) => m.keys).filter((k) => k === 'k1').length };
  }
  const lunch = (id: string, m = 30): Meal => ({ id, day, eatenAt: at(12, m), keys: ['other'] });
  const asked = (): FoodAdd => ({ food: 'Oat Bar', item: { ...item, key: 'k1' }, meal: 'Lunch', day, sentTo: null });

  it('a new meal that was made without its answer is found again, also with an earlier Lunch logged since', async () => {
    const s = server();
    const add = asked();
    s.next('lost', 'down');
    await expect(sendFoodAdd(s.deps, add)).rejects.toThrow('offline');
    s.meals.unshift(lunch('since', 0));
    await expect(sendFoodAdd(s.deps, add)).resolves.toBe('new-1');
    expect(s.count()).toBe(1);
    expect(s.meals).toHaveLength(2);
  });
  it('nothing arrived: Try again adds it to the day and meal first asked for', async () => {
    const s = server();
    const add = asked();
    s.next('down', 'down');
    await expect(sendFoodAdd(s.deps, add)).rejects.toThrow('offline');
    await sendFoodAdd(s.deps, add);
    expect(s.count()).toBe(1);
    expect(s.meals[0]).toMatchObject({ day });
  });
  it('goes to the same Lunch again, not to one logged before it since', async () => {
    const s = server([lunch('m1')]);
    const add = asked();
    s.next('lost', 'lost');
    await expect(sendFoodAdd(s.deps, add)).rejects.toThrow('offline');
    s.meals.unshift(lunch('since', 0));
    await expect(sendFoodAdd(s.deps, add)).resolves.toBe('m1');
    expect(s.count()).toBe(1);
  });
  it('keeps the meal it was started from after Edit meal was closed', async () => {
    const s = server([lunch('m1'), lunch('edited', 40)]);
    const add = asked();
    setEditMeal({ mealId: 'edited', day, meal: 'Lunch' });
    s.next('down', 'down');
    await expect(sendFoodAdd(s.deps, add)).rejects.toThrow('offline');
    setEditMeal(null);
    await expect(sendFoodAdd(s.deps, add)).resolves.toBe('edited');
  });
  const other = (): FoodAdd => ({ ...asked(), food: 'Banana', item: { ...item, key: 'k2' } });
  it('two foods failed and nothing arrived: both Try agains end in one Lunch', async () => {
    const s = server();
    const [a, b] = [asked(), other()];
    s.next('down', 'down', 'down', 'down');
    await expect(sendFoodAdd(s.deps, a)).rejects.toThrow('offline');
    await expect(sendFoodAdd(s.deps, b)).rejects.toThrow('offline');
    await sendFoodAdd(s.deps, a);
    await sendFoodAdd(s.deps, b);
    expect(s.meals.map((m) => m.keys)).toEqual([['k1', 'k2']]);
  });
  it('A failed, then B made Lunch: Try again puts A in that Lunch', async () => {
    const s = server();
    const a = asked();
    s.next('down', 'down');
    await expect(sendFoodAdd(s.deps, a)).rejects.toThrow('offline');
    await sendFoodAdd(s.deps, other());
    await sendFoodAdd(s.deps, a);
    expect(s.meals.map((m) => m.keys)).toEqual([['k2', 'k1']]);
  });
  it('the day cannot be read on Try again: nothing is sent, and the next try still adds it once', async () => {
    const s = server();
    const a = asked();
    s.next('lost', 'down');
    await expect(sendFoodAdd(s.deps, a)).rejects.toThrow('offline');
    const add = vi.spyOn(s.deps, 'add');
    s.deps.mealRefs.mockRejectedValueOnce(new Error('offline'));
    await expect(sendFoodAdd(s.deps, a)).rejects.toThrow('offline');
    expect(add).not.toHaveBeenCalled();
    await expect(sendFoodAdd(s.deps, a)).resolves.toBe('new-1');
    expect(s.count()).toBe(1);
  });
  it('the automatic second try does not read the day again', async () => {
    const s = server();
    s.next('down');
    await sendFoodAdd(s.deps, asked());
    expect(s.deps.mealRefs).toHaveBeenCalledTimes(1);
  });
  it('that meal deleted since: looked up afresh', async () => {
    const s = server([lunch('m1')]);
    const add = asked();
    s.next('down', 'down');
    await expect(sendFoodAdd(s.deps, add)).rejects.toThrow('offline');
    s.meals.splice(0, 1, lunch('m2'));
    await expect(sendFoodAdd(s.deps, add)).resolves.toBe('m2');
    expect(s.count()).toBe(1);
  });
});
