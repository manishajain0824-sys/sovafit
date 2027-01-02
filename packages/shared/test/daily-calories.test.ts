import { describe, expect, it } from 'vitest';
import { dailyLimits, dailyStep, goalAtKcal, goalWithGrams, recommendedRange, sameGoal } from '../src/food/daily-calories';
import { validateWeekPlan, zigzagSplit } from '../src/food/week-plan';

const saved = { calories: 1550, protein: 155, carbs: 138, fat: 42 };
const none = { protein: 0, carbs: 0, fat: 0 };
const extra = { protein: 0, carbs: 52, fat: 18 };

describe('goalAtKcal', () => {
  it('keeps protein and shares the change between carbs and fat in their ratio', () => {
    const up = goalAtKcal(saved, 1650);
    expect(up).toEqual({ calories: 1650, protein: 155, carbs: 153, fat: 47 });
    expect(goalAtKcal(saved, 1248)).toEqual({ calories: 1248, protein: 155, carbs: 93, fat: 28 });
    expect(Math.abs(up.carbs / up.fat - saved.carbs / saved.fat)).toBeLessThan(0.1);
  });
  it('the grams moved are worth about the kcal moved', () => {
    for (const kcal of [1000, 1300, 1700, 2100, 2700]) {
      const g = goalAtKcal(saved, kcal);
      expect(Math.abs(4 * (g.carbs - saved.carbs) + 9 * (g.fat - saved.fat) - (kcal - 1550))).toBeLessThanOrEqual(7);
    }
  });
  it('is exactly the goal it started from at its own calories, decimals kept', () => {
    const g = { calories: 1550, protein: 155.5, carbs: 138.4, fat: 41.7 };
    expect(goalAtKcal(g, 1550)).toEqual(g);
    expect(goalAtKcal(g, 1560).protein).toBe(155.5);
  });
  it('changes the calories only when there are no carbs and no fat', () => {
    expect(goalAtKcal({ calories: 1500, protein: 150, carbs: 0, fat: 0 }, 1700)).toEqual({ calories: 1700, protein: 150, carbs: 0, fat: 0 });
  });
  it('one of the two missing: the other takes the whole change', () => {
    expect(goalAtKcal({ calories: 1500, protein: 150, carbs: 100, fat: 0 }, 1600)).toEqual({ calories: 1600, protein: 150, carbs: 125, fat: 0 });
  });
  it('never goes below 0 g, above 1,000 g, below 0 or above 10,000 kcal', () => {
    expect(goalAtKcal(saved, 100)).toMatchObject({ carbs: 0, fat: 0 });
    expect(goalAtKcal(saved, -5).calories).toBe(0);
    const top = goalAtKcal(saved, 99999);
    expect(top.calories).toBe(10000);
    expect(top.carbs).toBeLessThanOrEqual(1000);
  });
});

describe('goalWithGrams', () => {
  it('typed grams move the calories by 4 / 4 / 9', () => {
    expect(goalWithGrams(saved, { protein: 165, carbs: 138, fat: 40 })).toEqual({ calories: 1572, protein: 165, carbs: 138, fat: 40 });
    expect(goalWithGrams(saved, saved)).toEqual(saved);
  });
});

describe('sameGoal', () => {
  it('compares all four numbers', () => {
    expect(sameGoal(saved, { ...saved })).toBe(true);
    expect(sameGoal(saved, { ...saved, fat: 42.1 })).toBe(false);
  });
});

describe('recommendedRange', () => {
  it('highest = maintenance + the kcal of gaining 0.5% of body weight a week', () => {
    // 70 kg = 154.32 lb; 0.5% = 0.7716 lb a week = 385.8 kcal a day.
    expect(recommendedRange({ floor: 1333, maintenance: 1714.4, weightKg: 70 })).toEqual({ lowest: 1333, highest: 2100 });
  });
  it('without maintenance or weight only the lowest is known', () => {
    expect(recommendedRange({ floor: 1200, maintenance: null, weightKg: 70 })).toEqual({ lowest: 1200, highest: null });
    expect(recommendedRange({ floor: 1200, maintenance: 1900, weightKg: null })).toEqual({ lowest: 1200, highest: null });
    expect(recommendedRange({ floor: 1200, maintenance: 1900, weightKg: 0 })).toEqual({ lowest: 1200, highest: null });
  });
  it('a highest that is not above the lowest is not shown', () => {
    expect(recommendedRange({ floor: 3000, maintenance: 1900, weightKg: 70 }).highest).toBeNull();
  });
});

describe('dailyLimits', () => {
  it('top: 300 g of carbs over the saved number, or the recommended highest when that is more', () => {
    expect(dailyLimits(saved, extra, 2, 2100).max).toBe(2750);
    expect(dailyLimits(saved, extra, 2, 3000).max).toBe(3000);
    expect(dailyLimits(saved, extra, 2, null).max).toBe(2750);
  });
  it('bottom: the lowest at which the lower days still have 0 g or more of every macro', () => {
    for (const n of [1, 2, 3]) {
      const { min } = dailyLimits(saved, extra, n, 2100);
      const days = [7, 6, 5].slice(0, n);
      const at = (kcal: number) => Object.values(zigzagSplit(goalAtKcal(saved, kcal), days, extra));
      expect(at(min).every((d) => d.carbs >= 0 && d.fat >= 0 && d.calories >= 0)).toBe(true);
      expect(at(min - 40).every((d) => d.carbs >= 0 && d.fat >= 0)).toBe(false);
      expect(validateWeekPlan(goalAtKcal(saved, min), { pattern: 'zigzag', highDays: days, extra }, 0).errors).toEqual([]);
    }
  });
  it('Linear: down to where carbs and fat are 0', () => {
    const { min } = dailyLimits(saved, none, 1, null);
    expect(goalAtKcal(saved, min).carbs + goalAtKcal(saved, min).fat).toBeLessThanOrEqual(1);
    expect(min).toBeGreaterThanOrEqual(0);
  });
  it('a plan that does not fit even now starts at the saved number', () => {
    expect(dailyLimits(saved, { protein: 0, carbs: 300, fat: 0 }, 3, null).min).toBe(1550);
  });
});

describe('dailyStep', () => {
  it('moves exactly 10 kcal and stops at the ends', () => {
    expect(dailyStep(1550, 1, { min: 1000, max: 2750 })).toBe(1560);
    expect(dailyStep(1550, -1, { min: 1000, max: 2750 })).toBe(1540);
    expect(dailyStep(1004, -1, { min: 1000, max: 2750 })).toBe(1000);
    expect(dailyStep(2750, 1, { min: 1000, max: 2750 })).toBe(2750);
    // A typed number outside the ends never jumps the wrong way.
    expect(dailyStep(3000, 1, { min: 1000, max: 2750 })).toBe(3000);
    expect(dailyStep(3000, -1, { min: 1000, max: 2750 })).toBe(2990);
  });
});
