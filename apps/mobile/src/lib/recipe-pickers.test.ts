import { describe, expect, it } from 'vitest';
import { MAX_RECIPE_CATEGORIES, RECIPE_CATEGORIES, emptyNutrients } from '@caltracker/shared';
import { categoryLine, minutesText, stepMinutes, stepServings, tapCategory, typedMinutes, unitChoices } from './recipe-pickers';

describe('the Recipe Editor’s picker sheets', () => {
  it('servings go up and down by 1, within 1 and 100, and a typed 2.5 stays possible', () => {
    expect(stepServings('6', 1)).toBe('7');
    expect(stepServings('2.5', -1)).toBe('1.5');
    expect(stepServings('1', -1)).toBe('1');
    expect(stepServings('100', 1)).toBe('100');
    expect(stepServings('', 1)).toBe('1');
    expect(stepServings('abc', -1)).toBe('1');
  });

  it('minutes go up and down by 5; below the first step there is no time', () => {
    expect(stepMinutes('10', 1)).toBe('15');
    expect(stepMinutes('10', -1)).toBe('5');
    expect(stepMinutes('5', -1)).toBe('');
    expect(stepMinutes('', -1)).toBe('');
    expect(stepMinutes('', 1)).toBe('5');
    expect(stepMinutes('1440', 1)).toBe('1440');
  });

  it('only whole minutes can be typed', () => {
    expect(typedMinutes('12 min')).toBe('12');
    expect(typedMinutes('abc')).toBe('');
    expect(typedMinutes('123456')).toBe('1234');
  });

  it('reads a time as people do', () => {
    expect(minutesText('')).toBeNull();
    expect(minutesText('10')).toBe('10 min');
    expect(minutesText('60')).toBe('1 h');
    expect(minutesText('90')).toBe('1 h 30 min');
  });

  it('counts all four lists, and says why a tap picks nothing at 12', () => {
    const full = RECIPE_CATEGORIES.slice(0, MAX_RECIPE_CATEGORIES);
    const extra = RECIPE_CATEGORIES[MAX_RECIPE_CATEGORIES];
    expect(categoryLine(4, false)).toBe('4 of 12 categories picked');
    expect(tapCategory(full, extra)).toEqual({ categories: full, refused: true });
    expect(categoryLine(12, true)).toBe('12 of 12 picked. Take one off first.');
    expect(tapCategory(full, full[0])).toEqual({ categories: full.slice(1), refused: false });
    expect(tapCategory([], extra)).toEqual({ categories: [extra], refused: false });
  });

  it('lists the food’s own units with their grams, then g and oz', () => {
    const snapshot = { name: 'Turkey bacon', brand: null, source: 'custom' as const, per100g: emptyNutrients(), servings: [{ label: 'slice', grams: 8.04 }] };
    const line = { key: 'k', foodVersionId: 'v', snapshot, servingLabel: 'slice', quantity: 10 };
    expect(unitChoices(line)).toEqual([
      { label: 'slice', shown: 'slice', grams: '8 g', on: true },
      { label: 'g', shown: 'g', grams: null, on: false },
      { label: 'oz', shown: 'oz', grams: '28 g', on: false },
    ]);
    // "100 g" is not in the drawing: only a line that already uses it still shows it.
    expect(unitChoices({ ...line, servingLabel: '100 g' }).map((u) => [u.label, u.on])).toEqual([['slice', false], ['100 g', true], ['g', false], ['oz', false]]);
  });
});
