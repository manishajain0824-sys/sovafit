import { describe, expect, it } from 'vitest';
import { emptyNutrients, type RecipeFormIngredient } from '@caltracker/shared';
import { keyedLines, lineNumbers, moveLine, nutritionCells, unitBoxWidth } from './recipe-ingredients';

const line = (over: Partial<RecipeFormIngredient> = {}): RecipeFormIngredient => ({
  foodVersionId: 'v1',
  snapshot: { name: 'Mozzarella', brand: null, source: 'custom', per100g: { ...emptyNutrients(), kcal: 140, protein: 31.1, carbs: 3.9, fat: 0 }, servings: [{ label: '1 slice', grams: 20 }] },
  servingLabel: 'g',
  quantity: 180,
  ...over,
});

describe('ingredient lines in the Recipe Editor', () => {
  it('each line gets one key and keeps it', () => {
    let n = 0;
    const first = keyedLines([line(), line()], () => `k${(n += 1)}`);
    expect(first.map((l) => l.key)).toEqual(['k1', 'k2']);
    expect(keyedLines([...first, line()], () => `k${(n += 1)}`).map((l) => l.key)).toEqual(['k1', 'k2', 'k3']);
  });
  it('moves a line down, up, and nowhere outside the list', () => {
    expect(moveLine(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveLine(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveLine(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
    expect(moveLine(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });
  it('the numbers follow the amount and the unit', () => {
    expect(lineNumbers(line())).toMatchObject({ kcal: '252 kcal', macros: 'P 56 g · C 7 g · F 0 g' });
    expect(lineNumbers(line({ servingLabel: '1 slice', quantity: 2 })).kcal).toBe('56 kcal');
    expect(lineNumbers(line({ quantity: 0 })).kcal).toBe('0 kcal');
    expect(lineNumbers(line({ quantity: 1000 })).kcal).toBe('1,400 kcal');
  });
  it('the Nutrition card shows whole kcal and one decimal for macros', () => {
    expect(nutritionCells({ kcal: 1434, protein: 1115.8, carbs: 28.3, fat: 5 }).map((c) => c.value)).toEqual(['1,434', '1,115.8 g', '28.3 g', '5.0 g']);
  });
});

describe('unitBoxWidth (the unit boxes of the Recipe Editor, Fable look 27 Dec 2026)', () => {
  it('is 62 as drawn for the short units of the drawing', () => {
    expect(unitBoxWidth(['slices', 'g', 'pc'])).toBe(62);
    expect(unitBoxWidth([])).toBe(62);
  });
  it('is wider when a unit is longer, the same for every row, so "1 medium" and "1 handful" show whole', () => {
    expect(unitBoxWidth(['slice', '1 medium', '1 handful'])).toBe(84);
    expect(unitBoxWidth(['1 handful'])).toBe(82);
    expect(unitBoxWidth(['serving', 'g'])).toBe(70);
  });
  it('never takes more than 96 from the name', () => {
    expect(unitBoxWidth(['1 tablespoon, heaped'])).toBe(96);
  });
  it('follows the text size as far as the label grows (1.4)', () => {
    expect(unitBoxWidth(['slices'], 1.4)).toBe(78);
    expect(unitBoxWidth(['slices'], 3.1)).toBe(78);
    expect(unitBoxWidth(['slices'], 0.8)).toBe(62);
  });
});
