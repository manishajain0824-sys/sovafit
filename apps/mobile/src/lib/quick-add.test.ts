import { describe, expect, it, vi } from 'vitest';
import { MEAL_ITEMS_MAX, type IsoDate } from '@caltracker/shared';
import type { FoodTarget } from './food-target';
import type { NewItem } from './food-items-api';
import type { MealBoxAt } from './serving-sheet';
import { QuickAddTooMany, addMealFromBox, isUnsure, quickAddFoods, tryAddFoods, unsureIds, withTick, withoutTick, type Ticks, type UnsureAdd } from './quick-add';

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
  const deps = { workspaceId: 'ws', mealRefs: () => Promise.resolve([]), add, isTransient: (e: unknown) => e === offline, wait: () => Promise.resolve(), newKey: () => `k${++n}` };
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
  it('hands over the keys once the foods are in, never after a failure: Undo removes exactly those', async () => {
    const { deps, keys, sent } = setup([refused]);
    const onAdded = vi.fn();
    await expect(quickAddFoods({ ...deps, onAdded }, target, 'logged:k', [oats, banana], keys)).rejects.toBe(refused);
    expect(onAdded).not.toHaveBeenCalled();
    await quickAddFoods({ ...deps, onAdded }, target, 'logged:k', [oats, banana], keys);
    expect(onAdded).toHaveBeenCalledExactlyOnceWith(sent(1).map((i) => i.key));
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

// Tap + on a past meal, as Add food does it: a phone whose signal and server the test controls.
describe('the serving box with a bad connection never logs a meal twice', () => {
  const lostReply = new Error('The network connection was lost.');
  const noSignal = new Error('Network request failed');
  const numbers = { macros: { calories: 411, protein: 10, carbs: 66, fat: 11 } };
  const at = (quantity: number, foods = true): MealBoxAt => ({ servings: 1, kcal: 411, problem: null, foods: foods ? [{ ...oats, quantity }] : [], ...(foods ? {} : numbers) });

  function phone(notes = new Set<string>()) {
    const day = new Map<string, string>(); // what the server holds: food key -> food
    const queued: unknown[] = [];
    const refuse = vi.fn();
    const now: { read?: Error; before?: Error; after?: Error } = {};
    const keys: Record<string, string> = {};
    let n = 0;
    const sent = vi.fn();
    const deps = (unsure: UnsureAdd) => ({
      workspaceId: 'ws',
      mealRefs: () => (now.read ? Promise.reject(now.read) : Promise.resolve([])),
      add: (_: unknown, items: NewItem | readonly NewItem[]) => {
        sent();
        if (now.before) return Promise.reject(now.before);
        for (const i of [items].flat<(NewItem | readonly NewItem[])[], 2>()) day.set(i.key ?? '', i.versionId);
        return now.after ? Promise.reject(now.after) : Promise.resolve('meal-1');
      },
      isTransient: () => true,
      isNoSignal: () => true,
      wait: () => Promise.resolve(),
      newKey: () => `k${++n}`,
      unsure,
    });
    const tap = (a: MealBoxAt, sources = ['m1', 'logged:k'], to: FoodTarget = target) => {
      const unsure = { notes, ids: unsureIds('ws', to, sources) };
      return addMealFromBox(
        { isUnsure: () => isUnsure(unsure), addFoods: async () => (await tryAddFoods(deps(unsure), to, sources.at(-1)!, a.foods, keys)).kind, queue: (q) => (queued.push(q), Promise.resolve(true)), refuse },
        a,
        numbers,
      );
    };
    return { day, queued, refuse, now, notes, tap, sent };
  }

  it('no signal before anything was sent: queued by its numbers, once', async () => {
    const p = phone();
    p.now.read = noSignal;
    expect(await p.tap(at(40))).toBe(true);
    expect(p.sent).not.toHaveBeenCalled();
    expect(p.queued).toEqual([numbers]);
  });
  it('saved but the reply was lost: not queued, and the box stays open', async () => {
    const p = phone();
    p.now.after = lostReply;
    expect(await p.tap(at(40))).toBe(false);
    expect([p.day.size, p.queued.length]).toEqual([1, 0]);
  });
  it('the reply was lost, then a second tap without signal: still one meal, also at another amount or from another list', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    p.now.read = noSignal;
    expect(await p.tap(at(40))).toBe(false);
    expect(await p.tap(at(80))).toBe(false);
    expect(await p.tap(at(40), ['m1', 'logged:other'])).toBe(false);
    expect(await p.tap(at(40), ['m2', 'logged:k'])).toBe(false); // the row now shows the meal just saved
    expect([p.day.size, p.queued.length]).toEqual([1, 0]);
  });
  it('dropped on the way, wording like no signal: the same, because it cannot be told apart', async () => {
    const p = phone();
    p.now.before = noSignal;
    expect(await p.tap(at(40))).toBe(false);
    expect(p.queued).toEqual([]);
  });
  it('the row lost its foods since (list not read again): its numbers are not queued on top either', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    expect(await p.tap(at(1, false))).toBe(false);
    expect(p.refuse).toHaveBeenCalledOnce();
    expect(p.queued).toEqual([]);
  });
  it('signal back: the retry adds nothing twice and clears the note, so a later add without signal is queued', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    delete p.now.after;
    expect(await p.tap(at(40))).toBe(true);
    expect([p.day.size, p.notes.size]).toEqual([1, 0]);
    p.now.read = noSignal;
    expect(await p.tap(at(40))).toBe(true);
    expect(p.queued).toHaveLength(1);
  });
  it('another day, meal or past meal is not held back', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    p.now.read = noSignal;
    expect(await p.tap(at(40), ['m9', 'logged:z'])).toBe(true);
    expect(await p.tap(at(40), undefined, { ...target, meal: 'Lunch' })).toBe(true);
    expect(await p.tap(at(40), undefined, { ...target, day: '2026-12-20' })).toBe(true);
    expect(p.queued).toHaveLength(3);
  });
  it('a meal with typed numbers only is queued, with or without signal', async () => {
    const p = phone();
    expect(await p.tap(at(1, false))).toBe(true);
    expect(p.queued).toEqual([numbers]);
  });
});

describe('the "Added" ticks', () => {
  it('Undo clears only the tick of its own add', () => {
    let t: Ticks = { at: '', rows: [] };
    t = withTick(t, 'day|Lunch', 'row', 'add-1');
    t = withTick(t, 'day|Lunch', 'row', 'add-2');
    expect(withoutTick(t, 'add-1').rows).toEqual([{ key: 'row', add: 'add-2' }]);
    expect(withoutTick(t, 'gone')).toEqual(t);
  });
  it('another meal or day starts without ticks', () => {
    expect(withTick({ at: 'day|Lunch', rows: [{ key: 'row', add: 'a' }] }, 'day|Dinner', 'x', 'b')).toEqual({ at: 'day|Dinner', rows: [{ key: 'x', add: 'b' }] });
  });
});
