// The boundary cases of supabase/tests/nutrition_week_plans.test.sql, run through validateWeekPlan: the database's
// save_nutrition_week_plan must refuse exactly the plans the shared code calls an error (same floor, same rounding).
import { describe, expect, it } from 'vitest';
import { validateWeekPlan, type WeekPlan } from '../../src/food/week-plan';

const a1 = { calories: 2000, protein: 150, carbs: 200, fat: 67 }; // coach floor 1,500
const a2 = { calories: 1300, protein: 100, carbs: 130, fat: 43 }; // floor 1,200
const a3 = { calories: 1100, protein: 90, carbs: 110, fat: 35 };
const a4 = { calories: 3000, protein: 150, carbs: 300, fat: 60 };
const zero = { protein: 0, carbs: 0, fat: 0 };
const zz = (highDays: number[], protein: number, carbs: number, fat: number): WeekPlan => ({
  pattern: 'zigzag',
  highDays,
  extra: { protein, carbs, fat },
});
const rest = (protein: number, carbs: number, fat: number): WeekPlan => ({ pattern: 'training_rest', train: zero, rest: { protein, carbs, fat } });
const codes = (base: typeof a1, plan: WeekPlan, floor: number) => validateWeekPlan(base, plan, floor).errors.map((e) => e.code);

describe('week plan rules match the database', () => {
  it.each([
    ['zigzag lower days 1,400 < 1,500', a1, zz([1, 3, 5], 100, 100, 0), 1500, ['floor_week_total']],
    ['zigzag lower days exactly 1,500', a1, zz([6], 0, 75, 300), 1500, []],
    ['zigzag 3,001 kcal over 6 days -> 1,499', a1, zz([6], 0, 75.2, 300), 1500, ['floor_week_total']],
    ['rest day exactly 1,500', a1, rest(0, -125, 0), 1500, []],
    ['rest day 1,499', a1, rest(0, -125.2, 0), 1500, ['floor_day']],
    ['Math.round(-500.5) = -500', a1, rest(0, -124, -0.5), 1500, []],
    ['rest day under 0 g fat', a1, rest(0, 0, -70), 1500, ['macro_below_zero', 'floor_day']],
    ['1,200 floor without a coach floor', a2, rest(0, -30, 0), 1200, ['floor_day']],
    ['base under 1,200', a3, zz([6], 0, 10, 0), 1200, ['floor_day']],
    ['zigzag lower day under 0 g fat', a4, zz([1, 2, 3], 0, 0, 90), 1200, ['macro_below_zero']],
  ] as const)('%s', (_name, base, plan, floor, expected) => {
    expect(codes(base, plan, floor)).toEqual(expected);
  });

  it('Linear is never an error, even under the floor', () => {
    expect(codes(a3, { pattern: 'linear' }, 1200)).toEqual([]);
  });
});
