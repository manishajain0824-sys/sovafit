// The planned-vs-eaten fixture of supabase/tests/n4_meal_plans.test.sql, run through the shared code: the database's
// private.planned_vs_eaten (and meal_plan_fit / meal_plan_slot_of / meal_plan_cycle_week / meal_plan_banned_word) must
// give exactly these answers. Change both together.
import { describe, expect, it } from 'vitest';
import { findBannedWord } from '../../src/food/day-feedback';
import {
  cycleWeekOf,
  fitCheck,
  planDay,
  plannedVsEaten,
  type EatenMeal,
  type PlanItem,
  type PlanOverride,
  type PlanVersion,
} from '../../src/food/meal-plan';
import { mealTypeForTime } from '../../src/food/meal-type';

const q = (id: string, week: number, day: number, slot: PlanItem['slot'], position: number, name: string,
  kcal: number, protein: number, carbs: number, fat: number, altGroup: number | null = null): PlanItem =>
  ({ id, week, day, slot, position, name, kcal, protein, carbs, fat, altGroup });

const version: PlanVersion = {
  id: 'v',
  cycleWeeks: 2,
  items: [
    q('i1', 1, 1, 'Breakfast', 0, 'Oats', 300, 20, 40, 8, 0),
    q('i2', 1, 1, 'Breakfast', 1, 'Eggs', 400, 10, 5, 30, 0),
    q('i3', 1, 1, 'Lunch', 0, 'Bowl', 600, 40, 60, 15),
    q('i4', 1, 1, 'Lunch', 1, 'Fruit', 150, 5.5, 30, 1),
    q('i5', 1, 1, 'Dinner', 0, 'Fish', 700, 45, 50, 25),
    q('i6', 1, 2, 'Lunch', 0, 'Wrap', 500, 30, 50, 15),
    q('i7', 2, 1, 'Breakfast', 0, 'Toast', 250, 12, 35, 6),
  ],
};
const assignment = { id: 'a', startsOn: '2026-12-14', endsOn: '2026-12-27' };
const overrides: PlanOverride[] = [
  { day: '2026-12-15', slot: 'Dinner', items: [q('o1', 1, 2, 'Dinner', 0, 'Curry', 450, 25, 40, 18)] },
  { day: '2026-12-15', slot: 'Lunch', cleared: true, items: [] },
];
const meal = (eatenAt: string, kcal: number, protein: number, planItemId: string | null = null): EatenMeal =>
  ({ eatenAt, kcal, protein, carbs: 0, fat: 0, planItemId });
const meals: Record<string, EatenMeal[]> = {
  '2026-12-14': [
    meal('2026-12-14T08:00:00Z', 300, 20, 'i1'),
    meal('2026-12-14T12:30:00Z', 500, 30, 'i6'),
    meal('2026-12-14T19:00:00Z', 800, 30),
    meal('2026-12-14T16:00:00Z', 200, 5),
  ],
  '2026-12-15': [meal('2026-12-15T19:30:00Z', 450, 25, 'o1')],
  '2026-12-21': [],
};
const planItemIds = new Set([...version.items.map((i) => i.id), 'o1']);
const n = (v: number | null | undefined, dp: number) => (v == null ? '' : v.toFixed(dp));

describe('meal plan logic matches the database', () => {
  it('planned vs eaten', () => {
    const rows = Object.keys(meals).flatMap((date) => {
      const day = planDay(version, assignment, overrides, date);
      return plannedVsEaten(day, meals[date] ?? [], planItemIds, 'UTC').slots.map((s) =>
        `${date} ${s.slot} ${s.state} ${n(s.planned?.kcal, 0)}/${n(s.planned?.protein, 1)} ${n(s.eaten?.kcal, 0)}/${n(s.eaten?.protein, 1)}`);
    });
    expect(rows.join(' | ')).toBe(
      '2026-12-14 Breakfast as_planned 300/20.0 300/20.0 | 2026-12-14 Lunch swapped 750/45.5 500/30.0 | ' +
        '2026-12-14 Dinner other 700/45.0 800/30.0 | 2026-12-14 Snack free / 200/5.0 | ' +
        '2026-12-15 Breakfast free / / | 2026-12-15 Lunch free / / | 2026-12-15 Dinner as_planned 450/25.0 450/25.0 | ' +
        '2026-12-15 Snack free / / | ' +
        '2026-12-21 Breakfast not_logged 250/12.0 / | 2026-12-21 Lunch free / / | 2026-12-21 Dinner free / / | 2026-12-21 Snack free / /',
    );
  });

  it('fit', () => {
    const cases: [number | null, number | null][] = [[2200, 2000], [2201, 2000], [1799, 2000], [1500, 2000], [null, 2000],
      [500, null], [500, 0], [1800, 2000]];
    expect(cases.map(([p, t]) => fitCheck(p, t))).toEqual([{ kind: 'fits' }, { kind: 'over', pct: 11 },
      { kind: 'under', pct: 11 }, { kind: 'under', pct: 25 }, { kind: 'free' }, { kind: 'fits' }, { kind: 'fits' }, { kind: 'fits' }]);
  });

  it('slot of a time, cycle week, banned words', () => {
    expect(['03:59', '04:00', '11:00', '15:00', '17:00', '22:00'].map((t) => mealTypeForTime(`2026-12-14T${t}:00Z`, 'UTC')))
      .toEqual(['Snack', 'Breakfast', 'Lunch', 'Snack', 'Dinner', 'Snack']);
    expect(['2026-12-14', '2026-12-20', '2026-12-21', '2026-12-28', '2026-12-13'].map((d) => cycleWeekOf('2026-12-16', d, 2)))
      .toEqual([1, 1, 2, 1, 2]);
    expect(['Detox week', 'Breakfast', 'Steadfast', 'No skipping'].map(findBannedWord)).toEqual(['detox', null, null, 'skipping']);
  });
});
