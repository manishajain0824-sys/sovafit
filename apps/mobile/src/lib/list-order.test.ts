import type { LoggedItem, MealSearchItem } from '@caltracker/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstListKind, SLOW_READ_MS, foodRowsInOrder, latestOnly, mealListInOrder, mealRowKeys, keepOrder, pastMealsInOrder } from './list-order';
import { createHiddenMarks, MARKS_WAIT_MS } from './hidden-marks';
import { LIST_WRITES_WAIT_MS } from './list-writes';
import { loggedMeals } from './log-meal-logic';

const keys = (r: { id: string; also?: string[] }) => ({ same: [r.id], also: r.also ?? [] });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).join('');
const row = (id: string, ...also: string[]) => ({ id, also });

describe('keepOrder', () => {
  const first = [row('a'), row('b'), row('c'), row('d')];
  it('keeps the first order whatever order the rows come back in', () => {
    expect(ids(keepOrder([row('c'), row('a'), row('d'), row('b')], first, keys))).toBe('abcd');
  });
  it('puts a row that was not there at the opening last', () => {
    expect(ids(keepOrder([row('x'), row('c'), row('a'), row('b'), row('d')], first, keys))).toBe('abcdx');
  });
  it('a new row stays visible in a full list: the last row makes room, the others do not move', () => {
    expect(ids(keepOrder([row('x'), row('c'), row('a'), row('b'), row('d')], first, keys, { limit: 4 }))).toBe('abcx');
    expect(ids(keepOrder([row('c'), row('a'), row('b'), row('d'), row('x')], first, keys, { limit: 4 }))).toBe('abcx');
    expect(ids(keepOrder([row('x'), row('y'), row('c'), row('a'), row('b'), row('d')], first, keys, { limit: 4 }))).toBe('abxy');
  });
  it('a row below the cut comes in last when it belongs in the list now, not while nothing changed', () => {
    expect(ids(keepOrder(first, first, keys, { limit: 2 }))).toBe('ab');
    expect(ids(keepOrder([row('d'), row('a'), row('b'), row('c')], first, keys, { limit: 3 }))).toBe('abd');
    expect(ids(keepOrder([row('b'), row('c'), row('d')], first, keys, { limit: 3 }))).toBe('bcd'); // a was removed
  });
  it('rows removed (now or on an earlier day): the rest still do not swap, and a new row is last', () => {
    const seven = [...'abcdefg'].map((id) => row(id));
    const show = (now: string) => ids(keepOrder([...now].map((id) => row(id)), seven, keys, { limit: 5 }));
    expect(show('cdefg')).toBe('cdefg');
    expect(show('gcdef')).toBe('cdefg'); // + on g
    expect(show('xcdefg')).toBe('cdefx');
    expect(show('cdefgx')).toBe('cdefx');
  });
  it('typed matches: a new row ranks where it belongs, the others keep their order around it', () => {
    expect(ids(keepOrder([row('d'), row('x'), row('a'), row('c'), row('b')], first, keys, { limit: 4, fresh: 'ranked' }))).toBe('axbc');
  });
  it('a removed row leaves, the others stay in order', () => {
    expect(ids(keepOrder([row('d'), row('a'), row('c')], first, keys))).toBe('acd');
  });
  it('finds a row by any of its keys, and a merged row takes its highest place', () => {
    const was = [row('a'), row('b', 'm1'), row('c'), row('d', 'm2')];
    expect(ids(keepOrder([row('x', 'm1'), row('c'), row('a')], was, keys))).toBe('axc');
    expect(ids(keepOrder([row('x', 'm2', 'm1'), row('c'), row('a')], was, keys))).toBe('axc');
  });
  it('gives a place to one row only: the one that is still the same', () => {
    const was = [row('a', 'm1'), row('b'), row('c')];
    // m1 got another food: it is a new row now, while the row it left is still there.
    expect(ids(keepOrder([row('x', 'm1'), row('a', 'm9'), row('b'), row('c')], was, keys))).toBe('abcx');
  });
  it('nothing read yet: as it comes', () => {
    expect(ids(keepOrder([row('b'), row('a')], [], keys))).toBe('ba');
  });
});

const T = '2026-12-24';
const item = (mealId: string, foodId: string, at: string, quantity = 1, position = 0): LoggedItem =>
  ({ id: `${mealId}-${foodId}`, mealId, foodId, versionId: `v-${foodId}`, name: foodId, servingLabel: '1 piece', quantity, position, kcal: 100 * quantity, protein: 1, carbs: 1, fat: 1, eatenAt: `${at}:00Z`, eatenOn: at.slice(0, 10), mealType: null });

describe('Recent & frequent foods', () => {
  const open = [item('m1', 'apple', '2026-12-20T08:00'), item('m2', 'apple', '2026-12-21T08:00'), item('m3', 'bread', '2026-12-22T08:00'), item('m4', 'corn', '2026-12-19T08:00')];
  const names = (now: LoggedItem[], hidden?: (id: string) => boolean) => foodRowsInOrder(now, open, T, hidden).map((r) => r.foodId).join(' ');
  it('a food added twice does not climb until the screen is opened again', () => {
    const now = [...open, item('m5', 'corn', '2026-12-24T08:00'), item('m6', 'corn', '2026-12-24T12:00'), item('m7', 'corn', '2026-12-24T18:00')];
    expect(names(now)).toBe('apple bread corn');
    expect(foodRowsInOrder(now, open, T).find((r) => r.foodId === 'corn')?.count).toBe(4);
    expect(foodRowsInOrder(now, now, T).map((r) => r.foodId)[0]).toBe('corn');
  });
  it('a full list: an eleventh food just logged shows last, the nine above it do not move', () => {
    const many = Array.from({ length: 11 }, (_, i) => item(`n${i}`, `food${String(i).padStart(2, '0')}`, `2026-12-${20 - i}T08:00`));
    const now = [...many, item('p1', 'food10', '2026-12-24T08:00'), item('p2', 'food10', '2026-12-24T09:00')];
    expect(foodRowsInOrder(now, many, T).map((r) => r.foodId)).toEqual([...many.slice(0, 9).map((m) => m.foodId), 'food10']);
  });
  it('a removed food makes room for the next one', () => {
    expect(names(open, (id) => id === 'apple')).toBe('bread corn');
  });
});

describe('Meals you logged', () => {
  const meal = (id: string, at: string, a: string, b: string, q = 1) => [item(id, a, at, q, 0), item(id, b, at, q, 1)];
  const open = [...meal('m1', '2026-12-23T08:00', 'eggs', 'toast'), ...meal('m2', '2026-12-22T08:00', 'oats', 'milk'), ...meal('m3', '2026-12-21T08:00', 'rice', 'beans')];
  const list = (now: LoggedItem[], sizes?: Map<string, { row: string; servings: number }>) => pastMealsInOrder(now, open, T, { sizes }).map((m) => m.contents).join(' / ');
  it('the meal just added again stays where it was', () => {
    expect(list([...open, ...meal('m9', '2026-12-24T08:00', 'rice', 'beans')])).toBe('eggs, toast / oats, milk / rice, beans');
  });
  it('also at another size, found by the meals of its row', () => {
    const sizes = new Map([['m3', { row: 'r', servings: 1 }], ['m9', { row: 'r', servings: 2 }]]);
    const now = [...open, ...meal('m9', '2026-12-24T08:00', 'rice', 'beans', 2)];
    expect(list(now, sizes)).toBe('eggs, toast / oats, milk / rice, beans');
    expect(pastMealsInOrder(now, open, T, { sizes })[2]).toMatchObject({ mealId: 'm9', servings: 2 });
  });
  it('a meal that got one more food keeps its place', () => {
    expect(list([...open, item('m2', 'banana', '2026-12-22T08:00', 1, 2)])).toBe('eggs, toast / oats, milk, banana / rice, beans');
  });
  it('a new meal comes last until the next opening', () => {
    expect(list([...open, ...meal('m8', '2026-12-24T08:00', 'fish', 'chips')])).toBe('eggs, toast / oats, milk / rice, beans / fish, chips');
  });
});

describe('Logged meals', () => {
  const own = (name: string, at: string, lastMealId: string, key = `own:${name}`): MealSearchItem =>
    ({ key, source: 'own', name, macros: { calories: 100, protein: null, carbs: null, fat: null }, coachMealId: null, count: 1, lastEatenAt: at, lastEatenOn: at.slice(0, 10), lastMealId });
  const open = [own('Soup', '2026-12-23T08:00:00Z', 'm1'), own('Pie', '2026-12-22T08:00:00Z', 'm2'), own('Tea', '2026-12-21T08:00:00Z', 'm3')];
  const list = (now: MealSearchItem[]) => keepOrder(loggedMeals(now, '', undefined, undefined, Infinity), loggedMeals(open, '', undefined, undefined, Infinity), mealRowKeys).map((m) => m.name).join(' ');
  it('logged again: same place', () => {
    expect(list([own('Soup', '2026-12-23T08:00:00Z', 'm1'), own('Pie', '2026-12-22T08:00:00Z', 'm2'), own('Tea', '2026-12-24T08:00:00Z', 'm7')])).toBe('Soup Pie Tea');
  });
  it('renamed or changed: same place, found by its meal', () => {
    expect(list([open[0], own('Apple pie', '2026-12-22T08:00:00Z', 'm2'), open[2]])).toBe('Soup Apple pie Tea');
  });
});

describe('the older Recent list and the matches of a typed name', () => {
  const own = (name: string, count: number): MealSearchItem =>
    ({ key: `own:${name}`, source: 'own', name, macros: { calories: 100, protein: null, carbs: null, fat: null }, coachMealId: null, count, lastEatenAt: '2026-12-20T08:00:00Z', lastEatenOn: '2026-12-20', lastMealId: `id-${name}` });
  it('a meal logged more often now does not climb', () => {
    const open = [own('Egg soup', 3), own('Egg pie', 2)];
    const now = [own('Egg soup', 3), own('Egg pie', 9)];
    for (const q of ['', 'egg']) {
      expect(mealListInOrder(now, open, q).map((m) => m.name)).toEqual(['Egg soup', 'Egg pie']);
      expect(mealListInOrder(now, now, q).map((m) => m.name)).toEqual(['Egg pie', 'Egg soup']);
    }
  });
});

describe('a new meal in a full list', () => {
  const own = (name: string, count: number): MealSearchItem =>
    ({ key: `own:${name}`, source: 'own', name, macros: { calories: 100, protein: null, carbs: null, fat: null }, coachMealId: null, count, lastEatenAt: '2026-12-20T08:00:00Z', lastEatenOn: '2026-12-20', lastMealId: `id-${name}` });
  const open = Array.from({ length: 12 }, (_, i) => own(`Egg ${String.fromCharCode(97 + i)}`, 20 - i));
  const now = [...open, own('Egg', 1)];
  it('shows first when its whole name is typed', () => {
    expect(mealListInOrder(now, open, 'egg').map((m) => m.name)[0]).toBe('Egg');
    expect(mealListInOrder(now, open, 'egg')).toHaveLength(8);
  });
  it('is the last row when nothing is typed', () => {
    const names = mealListInOrder(now, open, '').map((m) => m.name);
    expect(names).toEqual([...open.slice(0, 7).map((m) => m.name), 'Egg']);
  });
});

describe('firstListKind (which Recent list this opening shows)', () => {
  it('waits for the first read, then shows the foods, or the old list when there are none', () => {
    expect(firstListKind({ read: false, failed: false, hasLogged: false, marksReady: true })).toBeNull();
    expect(firstListKind({ read: true, failed: false, hasLogged: true, marksReady: true })).toBe('foods');
    expect(firstListKind({ read: true, failed: false, hasLogged: false, marksReady: true })).toBe('meals');
  });
  it('a slow read: the saved list, and grey rows only while there is none', () => {
    expect(firstListKind({ read: false, failed: false, hasLogged: false, slow: true, hasSaved: true, marksReady: true })).toBe('meals');
    expect(firstListKind({ read: false, failed: false, hasLogged: false, slow: true, hasSaved: false, marksReady: true })).toBeNull();
    expect(firstListKind({ read: false, failed: false, hasLogged: false, slow: false, hasSaved: true, marksReady: true })).toBeNull();
    expect(firstListKind({ read: true, failed: false, hasLogged: true, slow: true, hasSaved: true, marksReady: true })).toBe('foods');
  });
  it('the old list when the read failed, never when an earlier read is there', () => {
    expect(firstListKind({ read: false, failed: true, hasLogged: false, marksReady: true })).toBe('meals');
    expect(firstListKind({ read: true, failed: true, hasLogged: true, marksReady: true })).toBe('foods');
  });
});

describe('a slow signal while a Remove, Undo or heart is still saving: the marks land after SLOW_READ_MS', () => {
  afterEach(() => vi.useRealTimers());
  /** What the page has chosen `ms` after opening. The marks wait for the open saves, then never arrive. */
  const chosenAt = async (ms: number, loggedRead: boolean) => {
    vi.useFakeTimers();
    let marksReady = false;
    const marks = createHiddenMarks({
      before: () => new Promise((r) => setTimeout(r, LIST_WRITES_WAIT_MS)),
      read: () => new Promise(() => undefined),
      hide: () => Promise.resolve(),
      show: () => Promise.resolve(),
      onChange: (s) => (marksReady = s.ready),
    });
    void marks.load();
    await vi.advanceTimersByTimeAsync(ms);
    // As in add.tsx: the foods read is only used once the marks are ready.
    return firstListKind({ read: marksReady && loggedRead, failed: false, hasLogged: marksReady && loggedRead, slow: ms >= SLOW_READ_MS, hasSaved: true, marksReady });
  };
  const end = LIST_WRITES_WAIT_MS + MARKS_WAIT_MS;

  it('the foods are back: grey rows until the marks are there, then the foods, never the old meals list', async () => {
    expect(end).toBeGreaterThan(SLOW_READ_MS);
    expect(await chosenAt(SLOW_READ_MS + 100, true)).toBeNull();
    expect(await chosenAt(end + 1, true)).toBe('foods');
  });
  it('the foods are not back either: the saved meals once the wait for the marks is over', async () => {
    expect(await chosenAt(end - 100, false)).toBeNull();
    expect(await chosenAt(end + 1, false)).toBe('meals');
  });
});

it('with nothing being saved, the wait for the first read still outlasts the wait for the marks', () => {
  expect(SLOW_READ_MS).toBeGreaterThan(MARKS_WAIT_MS);
});

describe('latestOnly', () => {
  it('only the newest read may answer', () => {
    const start = latestOnly();
    const one = start();
    expect(one()).toBe(true);
    const two = start();
    expect([one(), two()]).toEqual([false, true]);
  });
});
