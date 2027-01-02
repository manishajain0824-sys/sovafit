import { describe, expect, it } from 'vitest';
import { calorieSplit, shownGrams } from '../../src/nutrition/recipe-nutrition';

describe('macro grams under one', () => {
  it('keeps one decimal, so a share of the calories never sits beside 0 g', () => {
    expect(shownGrams(0.32)).toBe(0.3);
    expect(calorieSplit({ protein: 0, carbs: 22, fat: 0.32 }).fat).toMatchObject({ grams: 0.3, percent: 3 });
  });

  it('stays whole from one gram up, and zero is zero', () => {
    expect([0, 0.04, 0.97, 1.4, 22.5].map(shownGrams)).toEqual([0, 0, 1, 1, 23]);
  });
});
