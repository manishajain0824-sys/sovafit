import { describe, expect, it } from 'vitest';
import { moreExceedsCap, itemTooLarge, amountStepFor, defaultAmountFor, foodErrorMessage, parseFoodAmount, stepAmountFor } from '../../src';

describe('amount by serving', () => {
  it('steps by 10 for g and ml, 0.5 for oz, 0.25 otherwise', () => {
    expect(amountStepFor('g')).toBe(10);
    expect(amountStepFor('ml')).toBe(10);
    expect(amountStepFor('oz')).toBe(0.5);
    expect(amountStepFor('1 cup')).toBe(0.25);
    expect(amountStepFor('katori')).toBe(0.25);
  });
  it('150 g steps to 160 and 140, never 150.25', () => {
    expect(stepAmountFor(150, 1, 'g')).toBe(160);
    expect(stepAmountFor(150, -1, 'g')).toBe(140);
    expect(stepAmountFor(155, 1, 'g')).toBe(165);
  });
  it('stays between one step and the database limit', () => {
    expect(stepAmountFor(10, -1, 'g')).toBe(10);
    expect(stepAmountFor(5, -1, 'g')).toBe(10);
    expect(stepAmountFor(9995, 1, 'g')).toBe(10000);
    expect(stepAmountFor(1, -1, 'oz')).toBe(0.5);
    expect(stepAmountFor(0.5, -1, 'oz')).toBe(0.5);
  });
  it('keeps the quarter steps for pieces, as before', () => {
    expect(stepAmountFor(1, 1, 'piece')).toBe(1.25);
    expect(stepAmountFor(0.25, -1, 'piece')).toBe(0.25);
  });
  it('starts a serving at 100 for grams and ml, 1 for the rest', () => {
    expect(defaultAmountFor('g')).toBe(100);
    expect(defaultAmountFor('ml')).toBe(100);
    expect(defaultAmountFor('oz')).toBe(1);
    expect(defaultAmountFor('1 cup')).toBe(1);
  });
  it('refuses more than 5,000 g in total', () => {
    expect(parseFoodAmount('5000', 1)).toBe(5000);
    expect(parseFoodAmount('5001', 1)).toBeNull();
    expect(parseFoodAmount('26', 200)).toBeNull();
    expect(parseFoodAmount('25', 200)).toBe(25);
    expect(parseFoodAmount('0', 1)).toBeNull();
    expect(parseFoodAmount('2', 0)).toBe(2);
  });
  it('explains a too-large item (23514)', () => {
    expect(foodErrorMessage('23514')).toMatch(/too large/);
  });
});

describe('moreExceedsCap', () => {
  it('turns + off before 5,000 g', () => {
    expect(moreExceedsCap(4990, 4990, 'g')).toBe(false);
    expect(moreExceedsCap(5000, 5000, 'g')).toBe(true);
    expect(moreExceedsCap(10, 4990, 'serving')).toBe(true);
    expect(moreExceedsCap(1, 100, 'serving')).toBe(false);
  });
});

describe('gramsPerServingOf (the 5,000 g limit on a saved meal’s amount box)', () => {
  it('is 1 for g and ml, 28.35 for oz and 0 (unknown) for cups and pieces', async () => {
    const { gramsPerServingOf } = await import('../../src/nutrition/amount');
    expect(gramsPerServingOf('g')).toBe(1);
    expect(gramsPerServingOf('ml')).toBe(1);
    expect(gramsPerServingOf('oz')).toBeCloseTo(28.3495, 3);
    expect(gramsPerServingOf('1 cup')).toBe(0);
  });
  it('so 5,001 g is refused and 5,000 g allowed, while a cup count is left to the database', async () => {
    const { gramsPerServingOf, parseFoodAmount } = await import('../../src/nutrition/amount');
    expect(parseFoodAmount('5,001', gramsPerServingOf('g'))).toBeNull();
    expect(parseFoodAmount('5000', gramsPerServingOf('g'))).toBe(5000);
    expect(parseFoodAmount('300', gramsPerServingOf('1 cup'))).toBe(300);
  });
});

describe('itemTooLarge', () => {
  it('is false up to 10,000 kcal and true above', () => {
    expect(itemTooLarge(10000)).toBe(false);
    expect(itemTooLarge(10001)).toBe(true);
  });
});
