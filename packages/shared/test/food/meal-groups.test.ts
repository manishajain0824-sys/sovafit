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
});
