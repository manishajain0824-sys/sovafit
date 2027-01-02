import { describe, expect, it } from 'vitest';
import { cookAmountText, scaleGrams, startCook, stepCook } from '../../src/index';

describe('scaleGrams', () => {
  it('scales by servings to cook over servings the recipe makes', () => {
    expect(scaleGrams(80, 6, 2)).toBe(240);
    expect(scaleGrams(100, 5, 2.5)).toBe(200);
    expect(scaleGrams(90, 1, 3)).toBe(30);
  });
  it('gives exactly the saved number when cooking what the recipe makes', () => {
    for (const [g, y] of [[33.3, 3], [0.1, 7], [152.7, 2.35]] as const) expect(scaleGrams(g, y, y)).toBe(g);
  });
  it('does not round', () => expect(scaleGrams(100, 1, 3)).toBeCloseTo(33.3333, 3));
  it('is null for anything that is not a positive number', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(scaleGrams(bad, 2, 2)).toBeNull();
      expect(scaleGrams(80, bad, 2)).toBeNull();
      expect(scaleGrams(80, 2, bad)).toBeNull();
    }
  });
});

describe('cookAmountText', () => {
  it('shows whole grams, and never "0 g"', () => {
    expect(cookAmountText(240)).toBe('240 g');
    expect(cookAmountText(12.5)).toBe('13 g');
    expect(cookAmountText(0.5)).toBe('1 g');
    expect(cookAmountText(0.49)).toBe('under 1 g');
  });
  it('is empty without an amount', () => {
    for (const none of [null, 0, -3, NaN, Infinity]) expect(cookAmountText(none)).toBe('');
  });
});

describe('startCook and stepCook', () => {
  it('starts at what the recipe makes', () => {
    expect(startCook(2)).toBe(2);
    expect(startCook(2.5)).toBe(2.5);
  });
  it('steps to whole numbers', () => {
    expect(stepCook(2, 1)).toBe(3);
    expect(stepCook(2, -1)).toBe(1);
    expect(stepCook(2.5, 1)).toBe(3);
    expect(stepCook(2.5, -1)).toBe(2);
  });
  it('stays between 1 and 100', () => {
    expect(stepCook(1, -1)).toBe(1);
    expect(stepCook(1.5, -1)).toBe(1);
    expect(stepCook(100, 1)).toBe(100);
    expect(stepCook(99.5, 1)).toBe(100);
  });
});
