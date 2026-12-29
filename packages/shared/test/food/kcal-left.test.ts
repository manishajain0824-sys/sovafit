import { describe, expect, it } from 'vitest';
import { KCAL_LEFT_MEETS_SHARE, goalDifference, mealLeft, withinShare } from '../../src/food/kcal-left';

// Approved drawing v7 (Luis, 28 Dec): the week shows only the difference from each day's goal (blue under, red over,
// green tick within 3 %), and the add-a-meal drawer counts down what is left of the day.
describe('withinShare (meets the goal)', () => {
  it('is within 3 % either side, inclusive', () => {
    expect(KCAL_LEFT_MEETS_SHARE).toBe(0.03);
    expect(withinShare(1495, 1500)).toBe(true);
    expect(withinShare(1455, 1500)).toBe(true); // exactly 3 % under
    expect(withinShare(1545, 1500)).toBe(true); // exactly 3 % over
    expect(withinShare(1454, 1500)).toBe(false);
    expect(withinShare(1546, 1500)).toBe(false);
  });
  it('an empty day never meets, and a goal of 0 or less is never met', () => {
    expect(withinShare(0, 1500)).toBe(false);
    expect(withinShare(0, 0)).toBe(false);
    expect(withinShare(100, 0)).toBe(false);
  });
});

describe('goalDifference (the week rows, drawing values)', () => {
  it('under, over and meets with whole numbers', () => {
    expect(goalDifference(700, 1297)).toEqual({ kind: 'under', amount: 597 });
    expect(goalDifference(1380, 1297)).toEqual({ kind: 'over', amount: 83 });
    expect(goalDifference(1495, 1500)).toEqual({ kind: 'meets', amount: 5 });
    expect(goalDifference(108, 110)).toEqual({ kind: 'meets', amount: 2 });
    expect(goalDifference(95, 100)).toEqual({ kind: 'under', amount: 5 });
    expect(goalDifference(142, 130)).toEqual({ kind: 'over', amount: 12 });
  });
  it('an empty day is under by the whole goal', () => {
    expect(goalDifference(0, 1500)).toEqual({ kind: 'under', amount: 1500 });
  });
  it('rounds grams to whole numbers and never shows -0', () => {
    expect(goalDifference(54.6, 100)).toEqual({ kind: 'under', amount: 45 });
    expect(goalDifference(100.2, 100)).toEqual({ kind: 'meets', amount: 0 });
  });
});

const goal = { kcal: 1297, protein: 100, carbs: 130, fat: 40 };
const none = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

describe('mealLeft (the drawer box)', () => {
  it('screen 1: an empty Monday, nothing typed', () => {
    const out = mealLeft({ goal, slot: 'Breakfast', meals: [{ slot: 'Breakfast', total: null }, { slot: 'Lunch', total: null }, { slot: 'Dinner', total: null }, { slot: 'Snack', total: null }], typed: null });
    expect(out).toEqual({
      kcal: 1297,
      protein: 100,
      carbs: 130,
      fat: 40,
      usedShare: 0,
      typedShare: 0,
      filled: [],
      afterThis: false,
      emptyMeals: 4,
      aboutEach: 325,
    });
  });
  it('screen 2: breakfast 350 planned, 350 typed for lunch, counting down', () => {
    const out = mealLeft({
      goal,
      slot: 'Lunch',
      meals: [{ slot: 'Breakfast', total: { kcal: 350, protein: 25, carbs: 35, fat: 12 } }, { slot: 'Lunch', total: null }, { slot: 'Dinner', total: null }, { slot: 'Snack', total: null }],
      typed: { kcal: 350, protein: 30, carbs: 35, fat: 10 },
    });
    expect(out.kcal).toBe(597);
    expect([out.protein, out.carbs, out.fat]).toEqual([45, 60, 18]);
    expect(out.filled).toEqual([{ slot: 'Breakfast', kcal: 350 }]);
    expect(out.afterThis).toBe(true);
    expect(out.emptyMeals).toBe(2);
    expect(out.aboutEach).toBe(300);
    expect(out.usedShare).toBeCloseTo(350 / 1297);
    expect(out.typedShare).toBeCloseTo(350 / 1297);
  });
  it('no gram goals: calories only', () => {
    const out = mealLeft({ goal: { kcal: 2000, protein: null, carbs: null, fat: null }, slot: 'Dinner', meals: [], typed: none });
    expect([out.protein, out.carbs, out.fat]).toEqual([null, null, null]);
    expect(out.kcal).toBe(2000);
  });
  it('a meal that already has something is not empty, and counts in what is used', () => {
    const out = mealLeft({ goal, slot: 'Lunch', meals: [{ slot: 'Lunch', total: { kcal: 400, protein: 0, carbs: 0, fat: 0 } }, { slot: 'Dinner', total: null }], typed: null });
    expect(out.kcal).toBe(897);
    expect(out.emptyMeals).toBe(1);
    expect(out.aboutEach).toBe(895);
  });
  it('over the goal: negative left, no "about each", the bar stays full', () => {
    const out = mealLeft({ goal, slot: 'Snack', meals: [{ slot: 'Breakfast', total: { kcal: 1200, protein: 0, carbs: 0, fat: 0 } }, { slot: 'Snack', total: null }], typed: { kcal: 200, protein: 0, carbs: 0, fat: 0 } });
    expect(out.kcal).toBe(-103);
    expect(out.aboutEach).toBeNull();
    expect(out.usedShare + out.typedShare).toBeLessThanOrEqual(1);
  });
  it('no empty meal left: no "about each"', () => {
    const out = mealLeft({ goal, slot: 'Lunch', meals: [{ slot: 'Lunch', total: null }], typed: { kcal: 100, protein: 0, carbs: 0, fat: 0 } });
    expect(out.emptyMeals).toBe(0);
    expect(out.aboutEach).toBeNull();
  });
});
