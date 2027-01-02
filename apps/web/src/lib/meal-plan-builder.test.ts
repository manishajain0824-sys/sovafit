import { describe, expect, it } from 'vitest';
import {
  addToCell,
  addToDays,
  cellTotals,
  copyMealToDays,
  daysText,
  assignSummary,
  cellGroups,
  copyDay,
  copyWeek,
  dayChip,
  dayTotals,
  endPlanLastDay,
  itemsFromRows,
  newQuickItem,
  numOr0,
  removeItem,
  swapItem,
  swapSuggestions,
  toPlanItems,
  toSavePlan,
  type BuilderItem,
} from './meal-plan-builder';

const WS = '00000000-0000-4000-8000-000000000001';
const FV = '00000000-0000-4000-8000-000000000005';
const RV = '00000000-0000-4000-8000-000000000006';
let n = 0;
const quick = (name: string, kcal: number, extra: Partial<BuilderItem> = {}): Omit<BuilderItem, 'key' | 'week' | 'day' | 'slot' | 'position' | 'altGroup'> => ({
  kind: 'quick', refId: null, servingLabel: null, quantity: null, name, kcal, protein: 10, carbs: 20, fat: 5, ...extra,
});
const put = (items: BuilderItem[], name: string, kcal: number, cell: { week: number; day: number; slot: 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack' } = { week: 1, day: 1, slot: 'Lunch' }, opts = {}) =>
  addToCell(items, cell, { ...quick(name, kcal) }, { makeKey: () => `k${++n}`, ...opts });

describe('addToCell', () => {
  it('puts items in a meal, one after the other', () => {
    const a = put([], 'Soup', 400);
    const b = put(a.items, 'Roll', 100);
    expect(b.items.map((i) => [i.name, i.position])).toEqual([['Soup', 0], ['Roll', 1]]);
    expect(b.problem).toBeNull();
  });
  it('refuses more than 10 items in a meal', () => {
    let items: BuilderItem[] = [];
    for (let i = 0; i < 10; i++) items = put(items, `Item ${i}`, 10).items;
    const r = put(items, 'Eleventh', 10);
    expect(r.items).toHaveLength(10);
    expect(r.problem).toMatch(/at most 10/);
  });
  it('offers a choice: up to 3 options share a group, a 4th is refused', () => {
    let items = put([], 'Soup', 400).items;
    const first = items[0]!;
    items = put(items, 'Wrap', 480, undefined, { choiceWith: first.key }).items;
    items = put(items, 'Salad', 350, undefined, { choiceWith: first.key }).items;
    expect(new Set(items.map((i) => i.altGroup)).size).toBe(1);
    expect(items.every((i) => i.altGroup === items[0]!.altGroup && i.altGroup !== null)).toBe(true);
    const r = put(items, 'Pie', 500, undefined, { choiceWith: first.key });
    expect(r.items).toHaveLength(3);
    expect(r.problem).toMatch(/up to 3/);
    expect(cellGroups(items)).toHaveLength(1);
    expect(cellGroups(items)[0]!.options).toHaveLength(3);
  });
  it('keeps two choice groups in one meal apart', () => {
    let items = put([], 'A', 100).items;
    items = put(items, 'B', 100, undefined, { choiceWith: items[0]!.key }).items;
    items = put(items, 'C', 100).items;
    items = put(items, 'D', 100, undefined, { choiceWith: items[2]!.key }).items;
    expect(new Set(items.map((i) => i.altGroup)).size).toBe(2);
  });
});

describe('removeItem and swapItem', () => {
  it('a choice left with one option is a plain item again', () => {
    let items = put([], 'Soup', 400).items;
    items = put(items, 'Wrap', 480, undefined, { choiceWith: items[0]!.key }).items;
    items = removeItem(items, items[1]!.key);
    expect(items).toHaveLength(1);
    expect(items[0]!.altGroup).toBeNull();
  });
  it('swaps one item for another in place (same place and choice group)', () => {
    let items = put([], 'Soup', 400).items;
    items = put(items, 'Wrap', 480, undefined, { choiceWith: items[0]!.key }).items;
    const out = swapItem(items, items[1]!.key, { ...quick('Salad', 350) });
    expect(out[1]).toMatchObject({ name: 'Salad', kcal: 350, position: 1, altGroup: items[1]!.altGroup });
  });
});

describe('swapSuggestions', () => {
  const lunch = (day: number, week = 1) => ({ week, day, slot: 'Lunch' as const });
  it('offers the other meals of the same slot in the plan, with the calorie difference', () => {
    let items = put([], 'Chicken rice bowl', 457, lunch(1)).items;
    items = put(items, 'Tuna wrap', 480, lunch(4)).items;
    items = put(items, 'Paneer bowl', 520, lunch(6)).items;
    items = put(items, 'Lentil soup', 430, lunch(5)).items;
    items = put(items, 'Oats', 380, { week: 1, day: 1, slot: 'Breakfast' }).items;
    const out = swapSuggestions(items, items.find((i) => i.name === 'Chicken rice bowl')!.key);
    expect(out.map((s) => [s.item.name, s.delta])).toEqual([['Tuna wrap', 23], ['Lentil soup', -27], ['Paneer bowl', 63]]);
    expect(out[0]!.item).not.toHaveProperty('key');
  });
  it('lists a meal once, leaves out the meal itself and recipe-book slots, and stops at three', () => {
    let items = put([], 'Soup', 450, lunch(1)).items;
    for (const [d, name] of [[2, 'Soup'], [3, 'Wrap'], [4, 'Wrap'], [5, 'Salad'], [6, 'Bowl'], [7, 'Curry']] as const) items = put(items, name, 450, lunch(d)).items;
    items = addToCell(items, lunch(1, 2), newQuickItem.pick('', { kcal: 500, protein: 0, carbs: 0, fat: 0 }), { makeKey: () => `k${++n}` }).items;
    const out = swapSuggestions(items, items[0]!.key);
    expect(out.map((s) => s.item.name)).toEqual(['Wrap', 'Salad', 'Bowl']);
  });
  it('is empty for an unknown item', () => {
    expect(swapSuggestions([], 'nope')).toEqual([]);
  });
});

describe('totals and chips', () => {
  const items = (() => {
    let x = put([], 'Soup', 400, { week: 1, day: 2, slot: 'Lunch' }).items;
    x = put(x, 'Wrap', 480, { week: 1, day: 2, slot: 'Lunch' }, { choiceWith: x[0]!.key }).items;
    x = put(x, 'Oats', 380, { week: 1, day: 2, slot: 'Breakfast' }).items;
    return x;
  })();
  it('counts the first option of a choice, not all of them', () => {
    expect(dayTotals(items, 1, 2)?.kcal).toBe(780);
  });
  it('is null on a free day', () => {
    expect(dayTotals(items, 1, 3)).toBeNull();
  });
  it('gives tick, arrow with percent, or dash, never words', () => {
    expect(dayChip(780, 800)).toMatchObject({ icon: 'tick', text: '' });
    expect(dayChip(680, 800)).toMatchObject({ icon: 'down', text: '15%', label: '15% below your target' });
    expect(dayChip(900, 800)).toMatchObject({ icon: 'up', text: '13%' });
    expect(dayChip(null, 800)).toMatchObject({ icon: 'dash', label: 'Free day' });
    expect(dayChip(500, null)).toMatchObject({ icon: 'tick' });
  });
});

describe('copy', () => {
  it('copies a day over another, replacing it and keeping choices', () => {
    let items = put([], 'Soup', 400, { week: 1, day: 1, slot: 'Lunch' }).items;
    items = put(items, 'Wrap', 480, { week: 1, day: 1, slot: 'Lunch' }, { choiceWith: items[0]!.key }).items;
    items = put(items, 'Old', 99, { week: 1, day: 3, slot: 'Dinner' }).items;
    const out = copyDay(items, { week: 1, day: 1 }, { week: 1, day: 3 }, () => `c${++n}`);
    expect(out.filter((i) => i.day === 3).map((i) => i.name)).toEqual(['Soup', 'Wrap']);
    expect(out.filter((i) => i.day === 3).every((i) => i.altGroup !== null)).toBe(true);
    expect(new Set(out.map((i) => i.key)).size).toBe(out.length);
  });
  it('copies a whole week', () => {
    let items = put([], 'Soup', 400, { week: 1, day: 5, slot: 'Lunch' }).items;
    items = copyWeek(items, 1, 2, () => `w${++n}`);
    expect(items.filter((i) => i.week === 2)).toHaveLength(1);
    expect(items.find((i) => i.week === 2)).toMatchObject({ day: 5, name: 'Soup' });
  });
});

describe('toSavePlan', () => {
  it('sends only what the server needs for each kind (it computes the numbers itself)', () => {
    let items = put([], 'Quick lunch', 400).items;
    items = addToCell(items, { week: 1, day: 1, slot: 'Dinner' }, { kind: 'food', refId: FV, servingLabel: '100 g', quantity: 2, name: 'Rice', kcal: 260, protein: 5, carbs: 56, fat: 1 }, { makeKey: () => `k${++n}` }).items;
    items = addToCell(items, { week: 1, day: 1, slot: 'Snack' }, { kind: 'recipe', refId: RV, servingLabel: '1 serving', quantity: 1, name: 'Bowl', kcal: 450, protein: 40, carbs: 40, fat: 10 }, { makeKey: () => `k${++n}` }).items;
    items = addToCell(items, { week: 1, day: 2, slot: 'Snack' }, newQuickItem.pick('Pick from recipe book', { kcal: 250, protein: 15, carbs: 30, fat: 8 }), { makeKey: () => `k${++n}` }).items;
    const p = toSavePlan(WS, { id: null, name: ' Steady week ', note: '', cycleWeeks: 2 }, items);
    expect(p).toMatchObject({ workspace_id: WS, name: 'Steady week', note: '', cycle_weeks: 2 });
    expect(p.id).toBeUndefined();
    const byKind: Record<string, Record<string, unknown>> = Object.fromEntries((p.items as Record<string, unknown>[]).map((i) => [String(i.kind), i]));
    expect(byKind['quick']).toMatchObject({ name: 'Quick lunch', kcal: 400, protein: 10, week: 1, day: 1, slot: 'Lunch', position: 0, alt_group: null });
    expect(byKind['food']).toEqual({ kind: 'food', week: 1, day: 1, slot: 'Dinner', position: 0, alt_group: null, food_version_id: FV, serving_label: '100 g', quantity: 2 });
    expect(byKind['recipe']).toMatchObject({ recipe_version_id: RV, serving_label: '1 serving', quantity: 1 });
    expect(byKind['recipe']).not.toHaveProperty('kcal');
    expect(byKind['pick']).toMatchObject({ kind: 'pick', name: 'Pick from recipe book', kcal: 250, fat: 8 });
  });
  it('keeps the id of an existing plan and drops items past the cycle', () => {
    const items = put([], 'Soup', 100, { week: 3, day: 1, slot: 'Lunch' }).items;
    const p = toSavePlan(WS, { id: FV, name: 'X', note: 'n', cycleWeeks: 2 }, items);
    expect(p.id).toBe(FV);
    expect(p.items).toEqual([]);
  });
});

describe('itemsFromRows and toPlanItems', () => {
  it('maps database rows to builder items and back to shared plan items', () => {
    const rows = [
      { id: 'a', week: 1, day: 2, slot: 'Lunch', position: 0, alt_group: null, kind: 'food', food_version_id: FV, recipe_version_id: null, coach_meal_id: null, serving_label: '100 g', quantity: 2, name: 'Rice', kcal: 260, protein_g: 5, carbs_g: 56, fat_g: 1 },
      { id: 'b', week: 1, day: 2, slot: 'Lunch', position: 1, alt_group: 3, kind: 'recipe', food_version_id: null, recipe_version_id: RV, coach_meal_id: null, serving_label: '1 serving', quantity: 1, name: 'Bowl', kcal: 450, protein_g: 40, carbs_g: 40, fat_g: 10 },
    ];
    const items = itemsFromRows(rows);
    expect(items[0]).toMatchObject({ key: 'a', kind: 'food', refId: FV, quantity: 2, kcal: 260, protein: 5 });
    expect(items[1]).toMatchObject({ kind: 'recipe', refId: RV, altGroup: 3 });
    expect(toPlanItems(items)[1]).toMatchObject({ id: 'b', week: 1, day: 2, slot: 'Lunch', altGroup: 3, protein: 40 });
  });
});

describe('assignSummary', () => {
  const totals = { '1-1': { kcal: 1647 }, '1-2': { kcal: 1530 }, '1-3': { kcal: 1522 } };
  it('says all days fit when they do', () => {
    expect(assignSummary({ '1-1': { kcal: 1800 }, '1-2': { kcal: 1750 } }, { calories: 1800, minCalories: 1600 }, 'Priya')).toEqual({ state: 'fits', lines: ['All 2 planned days are within 10% of Priya’s day target.'] });
  });
  it('flags below minimum as a warning that never blocks, and off-target days as Check', () => {
    const s = assignSummary(totals, { calories: 1800, minCalories: 1600 }, 'Sam');
    expect(s.state).toBe('below');
    expect(s.lines.join(' ')).toContain('under their minimum of 1,600');
    expect(s.lines.every((l) => /You can still assign\.$/.test(l))).toBe(true);
    const c = assignSummary({ '1-2': { kcal: 1530 } }, { calories: 1800, minCalories: 1400 }, 'Sam');
    expect(c.state).toBe('check');
    expect(c.lines[0]).toBe('Tue is 15% under Sam’s 1,800 kcal target. You can still assign.');
  });
  it('has nothing to compare without targets', () => {
    expect(assignSummary(totals, null, 'Sam')).toEqual({ state: 'none', lines: ['No calorie target to compare with yet.'] });
  });
});

describe('endPlanLastDay', () => {
  it('ends yesterday for a running plan, and never before the plan started', () => {
    expect(endPlanLastDay('2026-12-01', '2027-01-01', '2026-12-17')).toBe('2026-12-16');
    expect(endPlanLastDay('2026-12-20', '2027-01-01', '2026-12-17')).toBe('2026-12-19');
    expect(endPlanLastDay('2026-11-01', '2026-12-10', '2026-12-17')).toBe('2026-12-10');
  });
});

describe('numOr0', () => {
  it('reads a comma decimal like a dot decimal', () => {
    expect(numOr0('12,5')).toBe(12.5);
    expect(numOr0('12.5')).toBe(12.5);
    expect(numOr0(' 7 ')).toBe(7);
  });
  it('gives 0 for empty or unreadable text', () => {
    expect(numOr0('1,200')).toBe(1200);
    expect(numOr0('1,200.5')).toBe(1200.5);
    expect(numOr0('0,125')).toBe(0.125);
    expect(numOr0('')).toBe(0);
    expect(numOr0('abc')).toBe(0);
  });
});

describe('one add to several days', () => {
  const at = (day: number) => ({ week: 1, day, slot: 'Lunch' as const });
  const key = () => `d${++n}`;

  it('adds next to what a day already has, and reports the new keys', () => {
    const start = put([], 'Old', 100, at(2)).items;
    const out = addToDays(start, at(1), quick('Tacos', 546), [1, 2], { makeKey: key });
    expect(out.problem).toBeNull();
    expect(out.keys).toHaveLength(2);
    expect(out.items.filter((i) => i.day === 2).map((i) => i.name)).toEqual(['Old', 'Tacos']);
    expect(out.items.filter((i) => i.day === 1).map((i) => i.name)).toEqual(['Tacos']);
  });

  it('as a choice: an option next to the first item where the day has one, plain where it is empty', () => {
    const start = put([], 'Old', 100, at(2)).items;
    const out = addToDays(start, at(1), quick('Tacos', 546), [1, 2], { asChoice: true, makeKey: key });
    expect(out.items.filter((i) => i.day === 2).map((i) => i.altGroup)).toEqual([0, 0]);
    expect(out.items.find((i) => i.day === 1)?.altGroup).toBeNull();
  });

  it('all days or none: a full day refuses the whole add and is named', () => {
    let start: BuilderItem[] = [];
    for (let i = 0; i < 10; i++) start = put(start, `x${i}`, 1, at(3)).items;
    const out = addToDays(start, at(1), quick('Tacos', 546), [1, 3], { makeKey: key });
    expect(out.problem).toMatch(/^Wed: /);
    expect(out.items).toEqual(start);
    expect(out.keys).toEqual([]);
  });

  it('copies a meal, choices kept, next to what the target day has', () => {
    let start = put([], 'A', 100, at(1)).items;
    start = addToCell(start, at(1), quick('B', 200), { choiceWith: start[0]!.key, makeKey: key }).items;
    start = put(start, 'Old', 50, at(2)).items;
    const out = copyMealToDays(start, at(1), [2, 3], key);
    expect(out.problem).toBeNull();
    const tue = out.items.filter((i) => i.day === 2);
    expect(tue.map((i) => i.name)).toEqual(['Old', 'A', 'B']);
    expect(tue[1]!.altGroup).not.toBeNull();
    expect(tue[1]!.altGroup).toBe(tue[2]!.altGroup);
    expect(out.items.filter((i) => i.day === 3).map((i) => i.name)).toEqual(['A', 'B']);
    expect(out.keys).toHaveLength(4);
  });

  it('says which days', () => {
    expect(daysText([1])).toBe('Mon');
    expect(daysText([5, 1, 2, 4, 3])).toBe('Mon to Fri');
    expect(daysText([1, 3])).toBe('Mon, Wed');
    expect(daysText([1, 2])).toBe('Mon, Tue');
    expect(daysText([1, 2, 3, 4, 5, 6, 7])).toBe('every day');
  });
});

describe('client picks add nothing to the numbers', () => {
  const pick = newQuickItem.pick('', { kcal: 650, protein: 45, carbs: 60, fat: 20 });
  const cell = { week: 1, day: 1, slot: 'Dinner' as const };
  const items = addToCell([], cell, pick, { makeKey: () => 'pk' }).items;
  it('a cell with only a pick is empty for the left box; its day totals 0', () => {
    expect(cellTotals(items, cell)).toBeNull();
    expect(dayTotals(items, 1, 1)).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
});
