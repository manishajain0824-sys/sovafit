import { describe, expect, it, vi } from 'vitest';
import { MEAL_ITEMS_MAX, type IsoDate } from '@caltracker/shared';
import { setEditMeal, type FoodTarget } from './food-target';
import type { NewItem } from './food-items-api';
import type { MealBoxAt } from './serving-sheet';
import { readFileSync } from 'node:fs';
import { QuickAddTooMany, addKeyAt, addMealFromBox, fromRow, isUnsure, openFoodList, quickAddFoods, tryAddFoods, refreshAfterAdd, undoAdded, unsureIds, hasTick, withTick, withoutTick, type Ticks, type UnsureAdd } from './quick-add';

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
    expect(await quickAddFoods(deps, target, ['meal:m1'], [oats, banana], keys)).toBe('meal-1');
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]?.[0]).toMatchObject({ workspaceId: 'ws', eatenOn: '2026-12-19' });
    expect(sent(0)).toEqual([
      { ...oats, key: 'k1' },
      { ...banana, key: 'k2' },
    ]);
  });
  it('sends a recipe as a recipe (Assigned: + on a recipe), a food as before', async () => {
    const { deps, keys, sent } = setup();
    const soup = { versionId: 'rv-soup', servingLabel: '1 serving', quantity: 1, recipe: true };
    await quickAddFoods(deps, target, ['recipe:r1'], [soup, oats], keys);
    expect(sent(0)).toEqual([
      { ...soup, key: 'k1' },
      { ...oats, key: 'k2' },
    ]);
  });
  it('hands over the keys once the foods are in, never after a failure: Undo removes exactly those', async () => {
    const { deps, keys, sent } = setup([refused]);
    const onAdded = vi.fn();
    await expect(quickAddFoods({ ...deps, onAdded }, target, ['logged:k'], [oats, banana], keys)).rejects.toBe(refused);
    expect(onAdded).not.toHaveBeenCalled();
    await quickAddFoods({ ...deps, onAdded }, target, ['logged:k'], [oats, banana], keys);
    expect(onAdded).toHaveBeenCalledExactlyOnceWith(sent(1).map((i) => i.key));
  });
  it('keeps the keys after a failure, so Try again cannot add twice', async () => {
    const { deps, keys, sent } = setup([refused]);
    await expect(quickAddFoods(deps, target, ['food:oats'], [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    expect(sent(1)[0]?.key).toBe(sent(0)[0]?.key);
  });
  it('retries once after a dropped connection with the same keys', async () => {
    const { add, deps, keys, sent } = setup([offline]);
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    expect(add).toHaveBeenCalledTimes(2);
    expect(sent(1)).toEqual(sent(0));
  });
  it('drops the keys once added, so adding the same row again later is a new add', async () => {
    const { deps, keys, sent } = setup();
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    expect(sent(1)[0]?.key).not.toBe(sent(0)[0]?.key);
    expect(keys).toEqual({});
  });
  it('adds the version to log, under the same key even when a retry picks another one', async () => {
    const { deps, keys, sent } = setup([refused]);
    deps.versionsToLog.mockResolvedValueOnce(['v-oats-new']);
    await expect(quickAddFoods(deps, target, ['food:oats'], [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    expect(sent(0)).toEqual([{ ...oats, versionId: 'v-oats-new', key: 'k1' }]);
    expect(sent(1)).toEqual([{ ...oats, key: 'k1' }]);
  });
  it('reopened at another version, same key: the key goes by the food on the row, not the version the box opened at', async () => {
    const { deps, keys, sent } = setup([refused]);
    // The first box opened at the logged version (the look-up for a newer one took too long); its reply was lost.
    await expect(quickAddFoods(deps, target, ['food:oats'], [fromRow(oats, 'f-oats')], keys)).rejects.toBe(refused);
    // Reopened: now the look-up answered, and the box holds the newer version.
    await quickAddFoods(deps, target, ['food:oats'], [fromRow({ ...oats, versionId: 'v-oats-new' }, 'f-oats')], keys);
    expect(sent(0)).toEqual([{ ...oats, key: 'k1' }]);
    expect(sent(1)).toEqual([{ ...oats, versionId: 'v-oats-new', key: 'k1' }]); // and the row's food id is not sent along
  });
  it('saved at a newer version, reply lost, list read again: the row now shows that version, and the retry still has the same key', async () => {
    const { deps, keys, sent } = setup([refused]);
    deps.versionsToLog.mockResolvedValueOnce(['v-oats-new']);
    await expect(quickAddFoods(deps, target, ['food:oats'], [fromRow(oats, 'f-oats')], keys)).rejects.toBe(refused);
    // The save did land; the list was read again, so the row itself is at the newer version now.
    await quickAddFoods(deps, target, ['food:oats'], [fromRow({ ...oats, versionId: 'v-oats-new' }, 'f-oats')], keys);
    expect(sent(1)).toEqual([{ ...oats, versionId: 'v-oats-new', key: sent(0)[0]?.key }]);
    // It is in. Adding that row once more, on purpose, is a new add with a new key.
    await quickAddFoods(deps, target, ['food:oats'], [fromRow({ ...oats, versionId: 'v-oats-new' }, 'f-oats')], keys);
    expect(sent(2)[0]?.key).not.toBe(sent(1)[0]?.key);
    expect(deps.add).toHaveBeenCalledTimes(3);
  });
  it('addKeyAt: the food of the row when it is known, else the version as given; the amount is part of it', () => {
    expect(addKeyAt(oats)).toBe('v-oats|g|40');
    expect(addKeyAt(fromRow({ ...oats, versionId: 'v-oats-new' }, 'f-oats'))).toBe('f-oats|g|40');
    expect(addKeyAt(fromRow(oats, 'f-oats'))).toBe('f-oats|g|40');
    expect(addKeyAt(fromRow({ ...oats, quantity: 80 }, 'f-oats'))).toBe('f-oats|g|80');
    expect(fromRow(oats, undefined)).toEqual(oats);
  });
  it('both pickers hand the food of the row to the add (Recent on Add food, the lists on Search foods)', () => {
    const read = (p: string) => readFileSync(new URL(`../app/(app)/food/${p}`, import.meta.url), 'utf8');
    const add = read('add.tsx');
    expect(add).toContain("openBox({ kind: 'food', key, name: f.name, food: null, loadError: null, rowFoodId: f.foodId });");
    expect(add).toContain('quickAdd(box.key, [box.key], [fromRow(item, box.rowFoodId)])');
    const search = read('search.tsx');
    expect(search).toContain("setBox({ kind: 'food', key: r.id, name, food: r.atAmount, loadError: null, rowFoodId: r.id });");
    expect(search).toContain('quickAdd(box.food, fromRow(item, box.rowFoodId))');
    expect(search).toContain('const keyAt = addKeyAt(chosen);');
    // Recent rows logged at an older version open at the version to log, never at old false 0s.
    expect(search).toContain('fetchFoodToLog(add.versionId, add)');
    expect(search).not.toContain('fetchFoodVersion');
  });
  it('goes to the meal that was open in Edit meal when tapped, even if it closes while waiting or before the retry', async () => {
    const { add, deps, keys } = setup([offline]);
    setEditMeal({ ...target, mealId: 'edited' });
    deps.versionsToLog.mockImplementationOnce((l) => {
      setEditMeal(null);
      return Promise.resolve(l.map((i) => i.versionId));
    });
    await quickAddFoods(deps, target, ['food:oats'], [oats], keys);
    expect(add.mock.calls.map((c) => c[0])).toEqual([{ mealId: 'edited' }, { mealId: 'edited' }]);
  });
  it('gives another meal or day its own keys', async () => {
    const { deps, keys, sent } = setup([refused]);
    await expect(quickAddFoods(deps, target, ['food:oats'], [oats], keys)).rejects.toBe(refused);
    await quickAddFoods(deps, { ...target, meal: 'Lunch' }, ['food:oats'], [oats], keys);
    expect(sent(1)[0]?.key).not.toBe(sent(0)[0]?.key);
  });
  it(`refuses more than ${MEAL_ITEMS_MAX} foods without calling the server, and does nothing with none`, async () => {
    const { add, deps, keys } = setup();
    await expect(quickAddFoods(deps, target, ['meal:big'], Array.from({ length: MEAL_ITEMS_MAX + 1 }, () => oats), keys)).rejects.toBeInstanceOf(QuickAddTooMany);
    expect(await quickAddFoods(deps, target, ['meal:none'], [], keys)).toBeNull();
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
      isTransient: (e: unknown) => e !== refused,
      isNoSignal: (e: unknown) => e !== refused,
      isRefused: (e: unknown) => e === refused,
      wait: () => Promise.resolve(),
      newKey: () => `k${++n}`,
      versionsToLog: (l: readonly { versionId: string }[]) => Promise.resolve(l.map((i) => i.versionId)),
      unsure,
    });
    const tap = (a: MealBoxAt, sources = ['m1', 'logged:k'], to: FoodTarget = target) => {
      const unsure = { notes, ids: unsureIds('ws', to, sources) };
      return addMealFromBox(
        { isUnsure: () => isUnsure(unsure), addFoods: async () => (await tryAddFoods(deps(unsure), to, sources, a.foods, keys)).kind, queue: (q) => (queued.push(q), Promise.resolve(true)), refuse },
        a,
        numbers,
      );
    };
    // "Choose foods one by one", with the same keys and notes.
    const oneByOne = (foods: NewItem[], sources = ['m1', 'logged:k']) => quickAddFoods(deps({ notes, ids: unsureIds('ws', target, sources) }), target, sources, foods, keys);
    return { day, queued, refuse, now, notes, tap, sent, oneByOne, keys };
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
  it('refused by the server: nothing was saved, so without signal its numbers are queued after that', async () => {
    const p = phone();
    p.now.before = refused;
    expect(await p.tap(at(40))).toBe(false);
    expect([p.notes.size, p.queued.length]).toEqual([0, 0]);
    delete p.now.before;
    p.now.read = noSignal;
    expect(await p.tap(at(40))).toBe(true);
    expect(p.queued).toEqual([numbers]);
  });
  it('a lost reply, then refused (another tap, or the automatic retry): the note stays', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    delete p.now.after;
    p.now.before = refused;
    expect(await p.tap(at(80))).toBe(false);
    delete p.now.before;
    p.now.read = noSignal;
    expect(await p.tap(at(40))).toBe(false);
    expect(p.queued).toEqual([]);

    const notes = new Set<string>();
    const unsure = { notes, ids: unsureIds('ws', target, ['m1']) };
    const { deps } = setup([offline, refused]);
    await expect(quickAddFoods({ ...deps, isRefused: (e) => e === refused, unsure }, target, ['m1'], [oats], {})).rejects.toBe(refused);
    expect(isUnsure(unsure)).toBe(true);
  });
  it('a lost reply, then the same foods one by one: added once, also with one unticked or one more ticked', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap({ ...at(40), foods: [banana, { ...oats, quantity: 40 }] });
    delete p.now.after;
    expect(p.day.size).toBe(2);
    await p.oneByOne([oats]); // without the banana above it
    expect(p.day.size).toBe(2);

    const q = phone();
    q.now.after = lostReply;
    await expect(q.oneByOne([oats])).rejects.toBe(lostReply);
    delete q.now.after;
    expect(await q.tap({ ...at(40), foods: [banana, oats] })).toBe(true); // and the other way round
    expect(q.day.size).toBe(2);
  });
  it('the row shows the meal just saved: the box and the list still find the keys of the first try', async () => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40));
    delete p.now.after;
    await p.oneByOne([oats], ['m2', 'logged:k']);
    expect(p.day.size).toBe(1);
  });
  it.each([
    ['from the other list', ['m1', 'meal:m1'], ['m1', 'logged:k']],
    ['from the same row, now showing the meal just saved', ['m2', 'logged:k'], ['m1', 'meal:m1']],
  ])('a lost reply on the row, a retry %s: a later add is a second portion, and nothing is left behind', async (_, retry, later) => {
    const p = phone();
    p.now.after = lostReply;
    await p.tap(at(40), ['m1', 'logged:k']);
    delete p.now.after;
    expect(await p.tap(at(40), retry)).toBe(true);
    expect([p.day.size, p.notes.size, Object.keys(p.keys)]).toEqual([1, 0, []]);
    expect(await p.tap(at(40), later)).toBe(true);
    expect([p.day.size, p.notes.size]).toEqual([2, 0]);
  });
  it('the same food twice in a meal is two foods', async () => {
    const p = phone();
    await p.oneByOne([oats, oats]);
    expect(p.day.size).toBe(2);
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
  it('a merged row keeps its tick when a newer size gives it another key', () => {
    const t = withTick({ at: '', rows: [] }, 'day|Lunch', 'logged:old', 'add-1');
    expect(hasTick(t, 'day|Lunch', ['logged:new', 'logged:old'])).toBe(true);
    expect(hasTick(t, 'day|Lunch', ['logged:other'])).toBe(false);
    expect(hasTick(t, 'day|Dinner', ['logged:old'])).toBe(false);
  });
  it('another meal or day starts without ticks', () => {
    expect(withTick({ at: 'day|Lunch', rows: [{ key: 'row', add: 'a' }] }, 'day|Dinner', 'x', 'b')).toEqual({ at: 'day|Dinner', rows: [{ key: 'x', add: 'b' }] });
  });
});

describe('openFoodList ("Choose foods one by one")', () => {
  it('does nothing while an add is on its way: the box stays and no list opens', () => {
    const deps = { busy: true, close: vi.fn(), open: vi.fn() };
    openFoodList(deps, 'meal');
    expect([deps.close.mock.calls, deps.open.mock.calls]).toEqual([[], []]);
  });
  it('else closes the box and opens the list of that meal', () => {
    const deps = { busy: false, close: vi.fn(), open: vi.fn() };
    openFoodList(deps, 'meal');
    expect(deps.close).toHaveBeenCalledOnce();
    expect(deps.open).toHaveBeenCalledExactlyOnceWith('meal');
  });
});

describe('undoAdded (Undo on the toast)', () => {
  const setupUndo = () => ({ undoFoods: vi.fn(), removeMeal: vi.fn(), unmarkCopies: vi.fn() });
  it('foods that were added: takes back that add and no meal', () => {
    const deps = setupUndo();
    undoAdded(deps, { foods: 'add-1', meals: [] });
    expect(deps.undoFoods).toHaveBeenCalledExactlyOnceWith('add-1');
    expect(deps.removeMeal).not.toHaveBeenCalled();
  });
  it('meals kept on the phone: removes each one and its copied mark', () => {
    const deps = setupUndo();
    undoAdded(deps, { meals: [{ id: 'a' }, { id: 'b' }] });
    expect(deps.undoFoods).not.toHaveBeenCalled();
    expect(deps.removeMeal.mock.calls).toEqual([[{ id: 'a' }], [{ id: 'b' }]]);
    expect(deps.unmarkCopies).toHaveBeenCalledExactlyOnceWith(['a', 'b']);
  });
});

describe('refreshAfterAdd (the lists after an add or its Undo)', () => {
  const run = (foods: () => Promise<void>) => {
    const steps: string[] = [];
    let limit = () => {};
    const done = refreshAfterAdd({ foods: () => foods().finally(() => steps.push('foods')), day: () => void steps.push('day'), wait: () => new Promise<void>((r) => (limit = r)) });
    return { steps, done, limit: () => limit() };
  };
  it('reads the logged foods before the day, so the new meal is never shown without its foods', async () => {
    let answer = () => {};
    const r = run(() => new Promise<void>((ok) => (answer = ok)));
    await Promise.resolve();
    expect(r.steps).toEqual([]);
    answer();
    await r.done;
    expect(r.steps).toEqual(['foods', 'day']);
  });
  it('loads the day anyway when that read fails or takes too long', async () => {
    const failed = run(() => Promise.reject(new Error('offline')));
    await failed.done;
    expect(failed.steps).toEqual(['foods', 'day']);
    const slow = run(() => new Promise<void>(() => undefined));
    slow.limit();
    await slow.done;
    expect(slow.steps).toEqual(['day']);
  });
});
