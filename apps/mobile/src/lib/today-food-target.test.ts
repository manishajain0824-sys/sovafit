import { describe, expect, it } from 'vitest';
import { foodCard, foodLine } from './today-logic';
import { EMPTY_FEEDBACK, EMPTY_PLAN_STATE, foodDayTarget, withTrainingWeek, type PlanState } from './week-plan-logic';

// N3: the Today food card measures today's meals against the same per-day target as the Food tab (FoodCard uses
// food.dayTarget(today).targets, which is foodDayTarget over the provider's plan state).
const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
const meals = [{ name: 'Oats', macros: { calories: 500, protein: 20, carbs: 80, fat: 10 } }];
const FRI = '2026-12-11';
const zig: PlanState = { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra: { protein: 30, carbs: 60, fat: 10 } } }], temps: [], minCalories: null, trainingWeeks: {}, feedback: EMPTY_FEEDBACK };
const tr: PlanState = withTrainingWeek(
  { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'training_rest', train: { protein: 10, carbs: 40, fat: 0 }, rest: { protein: 0, carbs: -40, fat: 0 } } }], temps: [], minCalories: null, trainingWeeks: {}, feedback: EMPTY_FEEDBACK },
  '2026-12-07',
  [FRI],
);
const today = (plan: PlanState) => {
  const t = foodDayTarget(base, plan, FRI);
  return { t, card: foodCard(meals, t.targets), line: foodLine(meals, t.targets) };
};

describe('Today food card target', () => {
  it('no plan: unchanged (the base targets)', () => {
    const { t, card, line } = today(EMPTY_PLAN_STATE);
    expect(t.targets).toBe(base);
    expect(card).toEqual(foodCard(meals, base));
    expect(line.label).toBe('1,500 kcal left, 130 g protein to go');
  });
  it('Higher day: the higher target', () => {
    const { t, card, line } = today(zig);
    expect(t.kind).toBe('higher');
    expect(t.targets!.calories).toBe(2000 + 4 * 30 + 4 * 60 + 9 * 10);
    expect(card).toEqual(foodCard(meals, t.targets));
    expect(card).not.toEqual(foodCard(meals, base));
    expect(line.label).toBe('1,950 kcal left, 160 g protein to go');
  });
  it('Training day: the training target', () => {
    const { t, line } = today(tr);
    expect(t.kind).toBe('training');
    expect(t.targets!.calories).toBe(2000 + 4 * 10 + 4 * 40);
    expect(line.label).toBe('1,700 kcal left, 140 g protein to go');
  });
});
