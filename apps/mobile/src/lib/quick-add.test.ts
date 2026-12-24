import { describe, expect, it, vi } from 'vitest';
import { MEAL_ITEMS_MAX, type IsoDate } from '@caltracker/shared';
import { setEditMeal } from './food-target';
import { QuickAddTooMany, quickAddFoods } from './quick-add';

const target = { meal: 'Breakfast' as const, day: '2026-12-19' as IsoDate };
const oats = { versionId: 'v-oats', servingLabel: 'g', quantity: 40 };
const banana = { versionId: 'v-banana', servingLabel: 'medium', quantity: 1 };

const refused = new Error('refused');
const offline = new Error('offline');

function setup(fail: Error[] = []) {
  const add = vi.fn<(t: unknown, items: unknown) => Promise<string>>(() => {
    const e = fail.shift();
    return e ? Promise.reject(e) : Promise.resolve('meal-1');
  });
  let n = 0;
  const deps = { workspaceId: 'ws', mealRefs: () => Promise.resolve([]), add, isTransient: (e: unknown) => e === offline, wait: () => Promise.resolve(), newKey: () => `k${++n}`, versionsToLog: vi.fn((l: readonly { versionId: string }[]) => Promise.resolve(l.map((i) => i.versionId))) };
  const keys: Record<string, string> = {};
  const sent = (call: number) => add.mock.calls[call]?.[1] as { key: string }[];
  return { add, deps, keys, sent };
}

describe('quickAddFoods (Recent: + on a food, Add all on a meal)', () => {
  it('adds every food in one call, each with its own key, to the chosen meal and day', async () => {
    const { add, deps, keys, sent } = setup();
    expect(await quickAddFoods(deps, target, 'meal:m1', [oats, banana], keys)).toBe('meal-1');
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]?.[0]).toMatchObject({ workspaceId: 'ws', eatenOn: '2026-12-19' });
    expect(sent(0)).toEqual([
      { ...oats, key: 'k1' },
      { ...banana, key: 'k2' },
    ]);
  });
  it('keeps the keys after a failure, so Try again cannot add twice', async () => {
    const { deps, keys, sent } = setup([refused]);
    await expect(quickAddFoods(deps, target, 'food:oats', [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    expect(sent(1)[0]?.key).toBe(sent(0)[0]?.key);
  });
  it('retries once after a dropped connection with the same keys', async () => {
    const { add, deps, keys, sent } = setup([offline]);
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    expect(add).toHaveBeenCalledTimes(2);
    expect(sent(1)).toEqual(sent(0));
  });
  it('drops the keys once added, so adding the same row again later is a new add', async () => {
    const { deps, keys, sent } = setup();
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    expect(sent(1)[0]?.key).not.toBe(sent(0)[0]?.key);
    expect(keys).toEqual({});
  });
  it('adds the version to log, under the same key even when a retry picks another one', async () => {
    const { deps, keys, sent } = setup([refused]);
    deps.versionsToLog.mockResolvedValueOnce(['v-oats-new']);
    await expect(quickAddFoods(deps, target, 'food:oats', [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    expect(sent(0)).toEqual([{ ...oats, versionId: 'v-oats-new', key: 'k1' }]);
    expect(sent(1)).toEqual([{ ...oats, key: 'k1' }]);
  });
  it('goes to the meal that was open in Edit meal when tapped, even if it closes while waiting or before the retry', async () => {
    const { add, deps, keys } = setup([offline]);
    setEditMeal({ ...target, mealId: 'edited' });
    deps.versionsToLog.mockImplementationOnce((l) => {
      setEditMeal(null);
      return Promise.resolve(l.map((i) => i.versionId));
    });
    await quickAddFoods(deps, target, 'food:oats', [oats], keys);
    expect(add.mock.calls.map((c) => c[0])).toEqual([{ mealId: 'edited' }, { mealId: 'edited' }]);
  });
  it('gives another meal or day its own keys', async () => {
    const { deps, keys, sent } = setup([refused]);
    await expect(quickAddFoods(deps, target, 'food:oats', [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, { ...target, meal: 'Lunch' }, 'food:oats', [oats], keys);
    expect(sent(1)[0]?.key).not.toBe(sent(0)[0]?.key);
  });
  it(`refuses more than ${MEAL_ITEMS_MAX} foods without calling the server, and does nothing with none`, async () => {
    const { add, deps, keys } = setup();
    await expect(quickAddFoods(deps, target, 'meal:big', Array.from({ length: MEAL_ITEMS_MAX + 1 }, () => oats), keys)).rejects.toBeInstanceOf(QuickAddTooMany);
    expect(await quickAddFoods(deps, target, 'meal:none', [], keys)).toBeNull();
    expect(add).not.toHaveBeenCalled();
  });
});
