import { describe, expect, it } from 'vitest';
import { mealShares, topFoods, weekRecap, type RecapMeal } from '../../src/food/your-week';
import type { DayComparison, SlotComparison } from '../../src/food/meal-plan';

const slot = (state: SlotComparison['state']): SlotComparison => ({ slot: 'Lunch', state, planned: null, eaten: null });
const day = (date: string, ...states: SlotComparison['state'][]): DayComparison => ({ date, slots: states.map(slot), planned: null, eaten: null });
const meal = (over: Partial<RecapMeal>): RecapMeal => ({ name: 'Bowl', eatenAt: '2026-12-21T12:00:00Z', eatenOn: '2026-12-21', kcal: 500, protein: 40, carbs: 50, fat: 15, ...over });

describe('weekRecap', () => {
  it('counts a swapped meal as on plan and leaves free slots out', () => {
    const r = weekRecap({ days: [day('2026-12-21', 'as_planned', 'swapped', 'free'), day('2026-12-22', 'other', 'not_logged')], meals: [], proteinGoals: new Map() });
    expect(r).toMatchObject({ onPlan: 2, planned: 4, onPlanPct: 50 });
  });
  it('is 0 % with nothing planned', () => {
    expect(weekRecap({ days: [day('2026-12-21', 'free')], meals: [], proteinGoals: new Map() })).toMatchObject({ planned: 0, onPlanPct: 0, avgKcal: null, loggedDays: 0 });
  });
  it('counts protein days against each day goal and averages kcal over logged days only', () => {
    const meals = [meal({ protein: 80, kcal: 1500 }), meal({ eatenOn: '2026-12-22', protein: 50, kcal: 1900 }), meal({ eatenOn: '2026-12-22', protein: 5, kcal: 100 })];
    const r = weekRecap({ days: [], meals, proteinGoals: new Map([['2026-12-21', 80], ['2026-12-22', 100]]) });
    expect(r).toMatchObject({ proteinDays: 1, loggedDays: 2, avgKcal: 1750 });
  });
  it('a day without a goal never counts as reached', () => {
    expect(weekRecap({ days: [], meals: [meal({ protein: 999 })], proteinGoals: new Map([['2026-12-21', null]]) }).proteinDays).toBe(0);
  });
});

describe('mealShares', () => {
  it('adds up to exactly 100 and follows the meal type of the time', () => {
    const meals = [meal({ eatenAt: '2026-12-21T08:00:00Z', kcal: 300 }), meal({ eatenAt: '2026-12-21T13:00:00Z', kcal: 300 }), meal({ eatenAt: '2026-12-21T18:00:00Z', kcal: 300 })];
    const s = mealShares(meals, 'kcal', 'UTC');
    expect(s.reduce((n, x) => n + x.pct, 0)).toBe(100);
    expect(s.map((x) => x.slot)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    expect(s.find((x) => x.slot === 'Snack')!.pct).toBe(0);
  });
  it('is all 0 with nothing logged', () => {
    expect(mealShares([], 'kcal').every((x) => x.pct === 0)).toBe(true);
  });
});

describe('topFoods', () => {
  it('groups by name ignoring case, sorts by the metric and cuts to the limit', () => {
    const meals = [meal({ name: 'Oats', kcal: 300, protein: 10 }), meal({ name: 'oats', kcal: 300, protein: 12 }), meal({ name: 'Chicken', kcal: 500, protein: 45 }), meal({ name: 'Rice', kcal: 400, protein: 8 }), meal({ name: null })];
    expect(topFoods(meals, 'kcal', 2).map((f) => [f.name, f.kcal])).toEqual([['Oats', 600], ['Chicken', 500]]);
    expect(topFoods(meals, 'protein', 3).map((f) => f.name)).toEqual(['Chicken', 'Oats', 'Rice']);
  });
});

describe('mealShares with a stored type', () => {
  it('counts a Lunch logged at 10:40 as Lunch', () => {
    const meal = { name: null, eatenAt: '2026-12-20T10:40:00Z', eatenOn: '2026-12-20', kcal: 500, protein: 0, carbs: 0, fat: 0, mealType: 'lunch' } as RecapMeal;
    expect(mealShares([meal], 'kcal', 'UTC').find((s) => s.slot === 'Lunch')?.pct).toBe(100);
  });
});
