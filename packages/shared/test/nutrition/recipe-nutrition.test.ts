import { describe, expect, it } from 'vitest';
import { emptyNutrients, recipeTotals, type FoodSnapshot, type RecipeIngredient } from '../../src/nutrition/food-nutrients';
import { calorieSplit, recipeCalorieSplit, recipeNutritionTable, recipeSteps } from '../../src/nutrition/recipe-nutrition';

const food = (name: string, kcal: number, protein: number, carbs: number, fat: number): FoodSnapshot => ({
  name,
  brand: null,
  source: 'usda',
  per100g: { ...emptyNutrients(), kcal, protein, carbs, fat },
  servings: [],
});
const chickpeas: RecipeIngredient = { snapshot: food('Chickpeas, cooked', 165, 9, 27, 2.6), grams: 400 };
const rice: RecipeIngredient = { snapshot: food('Basmati rice, cooked', 130, 2.7, 28, 0.3), grams: 200 };
const oil: RecipeIngredient = { snapshot: food('Olive oil', 884, 0, 0, 100), grams: 20 };
const lines = [chickpeas, rice, oil];

describe('recipeNutritionTable', () => {
  it('whole recipe: each row is per-100g times grams, in order', () => {
    const t = recipeNutritionTable(lines, 4, 'recipe');
    expect(t.rows.map((r) => r.name)).toEqual(['Chickpeas, cooked', 'Basmati rice, cooked', 'Olive oil']);
    expect(t.rows[0]).toMatchObject({ index: 0, grams: 400, kcal: 660, protein: 36, carbs: 108, fat: 10 });
    expect(t.rows[2]).toMatchObject({ grams: 20, kcal: 177, protein: 0, carbs: 0, fat: 20 });
  });

  it('per serving divides every row and the grams by the servings', () => {
    const t = recipeNutritionTable(lines, 4, 'serving');
    expect(t.rows[0]).toMatchObject({ grams: 100, kcal: 165, protein: 9, carbs: 27 });
    expect(t.rows[1]).toMatchObject({ grams: 50, kcal: 65 });
  });

  it('totals match recipeTotals (the numbers the list and the client app show)', () => {
    const totals = recipeTotals(lines, 4);
    const serving = recipeNutritionTable(lines, 4, 'serving').totals;
    expect(serving).toEqual({ kcal: totals.perServing.kcal, protein: Math.round(totals.perServing.protein), carbs: Math.round(totals.perServing.carbs), fat: Math.round(totals.perServing.fat) });
    expect(recipeNutritionTable(lines, 4, 'recipe').totals.kcal).toBe(Math.round(totals.total.kcal));
  });

  it('servings below 1 or not a number count as 1; an empty recipe is all zeros', () => {
    expect(recipeNutritionTable(lines, 0, 'serving').totals).toEqual(recipeNutritionTable(lines, 1, 'recipe').totals);
    expect(recipeNutritionTable(lines, Number.NaN, 'serving').totals).toEqual(recipeNutritionTable(lines, 1, 'recipe').totals);
    expect(recipeNutritionTable([], 4, 'serving')).toEqual({ view: 'serving', rows: [], totals: { kcal: 0, protein: 0, carbs: 0, fat: 0 } });
  });
});

describe('recipeCalorieSplit', () => {
  // Rounding a serving to whole grams first would read 48 / 6 / 46 against 48 / 5 / 47 for the whole recipe.
  const two: RecipeIngredient[] = [
    { snapshot: food('Turkey', 220, 27.4, 0, 12), grams: 250 },
    { snapshot: food('Onions', 40, 1.1, 9.3, 0.1), grams: 80 },
  ];
  const percents = (s: ReturnType<typeof calorieSplit>) => [s.protein.percent, s.carbs.percent, s.fat.percent];

  it('gives the same percentages per serving and for the whole recipe, from the unrounded sums', () => {
    for (const servings of [1, 2, 3, 7]) {
      expect(percents(recipeCalorieSplit(two, servings, 'serving'))).toEqual([48, 5, 47]);
      expect(percents(recipeCalorieSplit(two, servings, 'recipe'))).toEqual([48, 5, 47]);
    }
  });

  it("shows the grams of the view asked for, the same as that view's totals row", () => {
    for (const view of ['serving', 'recipe'] as const) {
      const s = recipeCalorieSplit(two, 2, view);
      const { protein, carbs, fat } = recipeNutritionTable(two, 2, view).totals;
      expect([s.protein.grams, s.carbs.grams, s.fat.grams]).toEqual([protein, carbs, fat]);
    }
  });

  it('is all zeros for an empty recipe', () => {
    expect(percents(recipeCalorieSplit([], 2, 'serving'))).toEqual([0, 0, 0]);
  });
});

describe('calorieSplit', () => {
  it('uses protein×4, carbs×4 and fat×9', () => {
    const s = calorieSplit({ protein: 34, carbs: 58, fat: 16 });
    expect(s.protein.kcal).toBe(136);
    expect(s.carbs.kcal).toBe(232);
    expect(s.fat.kcal).toBe(144);
    expect(s.kcal).toBe(512);
    expect([s.protein.percent, s.carbs.percent, s.fat.percent]).toEqual([27, 45, 28]);
  });

  it('whole percents always add to 100', () => {
    for (const m of [{ protein: 1, carbs: 1, fat: 1 }, { protein: 10, carbs: 33, fat: 7 }, { protein: 0.4, carbs: 99, fat: 12 }]) {
      const s = calorieSplit(m);
      expect(s.protein.percent + s.carbs.percent + s.fat.percent).toBe(100);
    }
  });

  it('no calories gives zeros, and bad or negative input counts as 0', () => {
    expect(calorieSplit({ protein: 0, carbs: 0, fat: 0 })).toMatchObject({ kcal: 0, protein: { percent: 0 }, carbs: { percent: 0 }, fat: { percent: 0 } });
    expect(calorieSplit({ protein: -5, carbs: Number.NaN, fat: 10 }).fat.percent).toBe(100);
  });

  it('a single macro is 100%', () => {
    expect(calorieSplit({ protein: 20, carbs: 0, fat: 0 }).protein.percent).toBe(100);
  });
});

describe('recipeSteps', () => {
  it('one step per line, dropping blank lines and typed numbers or dashes', () => {
    expect(recipeSteps('Heat the oil.\n\n2. Roast the tomatoes.\r\n- Serve over rice.\n  3) Add spinach.')).toEqual(['Heat the oil.', 'Roast the tomatoes.', 'Serve over rice.', 'Add spinach.']);
  });
  it('keeps a line that only starts with a quantity', () => {
    expect(recipeSteps('200 g chickpeas in the pan')).toEqual(['200 g chickpeas in the pan']);
  });
  it('empty text has no steps', () => {
    expect(recipeSteps('  \n ')).toEqual([]);
  });
});
