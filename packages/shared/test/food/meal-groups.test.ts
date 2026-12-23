import { describe, expect, it } from 'vitest';
import { mealGroups } from '../../src/food/meal-groups';

const m = (id: string, hour: number, kcal: number | null, name: string | null = id) => ({
  id,
  name,
  eatenAt: new Date(2026, 11, 7, hour, 0).toISOString(),
  macros: { calories: kcal, protein: null, carbs: null, fat: null },
});

describe('mealGroups', () => {
  it('always returns Breakfast, Lunch, Dinner, Snack in that order, empty when nothing is logged', () => {
    const g = mealGroups([]);
    expect(g.map((x) => x.type)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    expect(g.every((x) => x.meals.length === 0 && x.calories === 0)).toBe(true);
  });
  it('groups by the time eaten and adds up kcal (a missing kcal counts 0)', () => {
    const g = mealGroups([m('eggs', 8, 300), m('toast', 9, 210), m('rice', 12, 620), m('nuts', 16, null), m('late', 23, 100)]);
    expect(g[0]).toMatchObject({ type: 'Breakfast', calories: 510 });
    expect(g[0]!.meals.map((x) => x.id)).toEqual(['eggs', 'toast']);
    expect(g[1]).toMatchObject({ type: 'Lunch', calories: 620 });
    expect(g[2]!.meals).toEqual([]);
    expect(g[3]).toMatchObject({ type: 'Snack', calories: 100 });
    expect(g[3]!.meals).toHaveLength(2);
  });
  it('orders meals inside a group by time', () => {
    const g = mealGroups([m('b', 10, 1), m('a', 7, 1)]);
    expect(g[0]!.meals.map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('rounds each meal to whole kcal so the pills add up to the day total (largest remainder)', () => {
    // 100.4 + 100.4 + 100.4 = 301.2 -> day 301; plain rounding would give 100 + 100 + 100 = 300.
    const g = mealGroups([m('a', 8, 100.4), m('b', 12, 100.4), m('c', 19, 100.4)]);
    const pills = g.map((x) => x.calories);
    expect(pills.reduce((a, b) => a + b, 0)).toBe(301);
    expect(pills.every(Number.isInteger)).toBe(true);
    // 0.5 + 0.5 = 1 -> the extra kcal goes to the earlier of equal remainders.
    expect(mealGroups([m('a', 8, 0.5), m('b', 12, 0.5)]).map((x) => x.calories)).toEqual([1, 0, 0, 0]);
  });
});

describe('mealGroups with a stored type', () => {
  it('puts a Lunch logged at 10:40 under Lunch, not Breakfast; a meal with no type still goes by time', () => {
    const lunchEarly = { ...m('a', 10, 300), eatenAt: '2026-12-20T10:40:00Z', mealType: 'lunch' };
    const plain = { ...m('b', 9, 200), eatenAt: '2026-12-20T09:00:00Z' };
    const g = mealGroups([lunchEarly, plain], 'UTC');
    expect(g.find((x) => x.type === 'Lunch')?.meals.map((x) => x.id)).toEqual(['a']);
    expect(g.find((x) => x.type === 'Breakfast')?.meals.map((x) => x.id)).toEqual(['b']);
  });
});
