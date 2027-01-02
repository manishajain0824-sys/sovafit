/**
 * The recipe page's Nutrition tab, pure (no storage, no UI): a table of kcal, protein, carbs and fat per ingredient with a
 * totals row, and the "Where the calories come from" split. Every number is worked out from the ingredients the recipe
 * stores (per-100 g food values times grams), never typed. Per serving divides by the servings the recipe makes.
 */
import { scaleNutrients, type RecipeIngredient } from './food-nutrients';

export type RecipeNutritionView = 'serving' | 'recipe';

export type RecipeNutritionRow = {
  /** Index of the ingredient in the list given, so a row can be matched back to its line. */
  index: number;
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
};

export type RecipeNutritionTable = {
  view: RecipeNutritionView;
  rows: RecipeNutritionRow[];
  /** The totals row: the unrounded sum, then rounded once (so it can differ by 1 from the rounded rows added up). */
  totals: { kcal: number; protein: number; carbs: number; fat: number };
};

const round = (n: number, places = 0): number => {
  const f = 10 ** places;
  const v = Math.round((Number.isFinite(n) ? n : 0) * f) / f;
  return v === 0 ? 0 : v;
};

/** Macro grams as shown: whole, but one decimal under 1 g, so a share of the calories never sits beside "0 g". */
export const shownGrams = (n: number): number => round(n, n < 0.95 ? 1 : 0);

/**
 * Per-ingredient kcal, protein, carbs and fat (whole numbers for kcal, one decimal for grams, then shown as shownGrams) for the whole recipe, or for one serving (÷ servings; below 1 counts as 1). Rows keep the ingredient order.
 */
export function recipeNutritionTable(ingredients: readonly RecipeIngredient[], yieldServings: number, view: RecipeNutritionView): RecipeNutritionTable {
  const { rows, sum } = nutritionSums(ingredients, yieldServings, view);
  return { view, rows, totals: { kcal: round(sum.kcal), protein: shownGrams(sum.protein), carbs: shownGrams(sum.carbs), fat: shownGrams(sum.fat) } };
}

/** The rows, and the unrounded sums they come from. */
function nutritionSums(ingredients: readonly RecipeIngredient[], yieldServings: number, view: RecipeNutritionView) {
  const by = view === 'serving' && yieldServings >= 1 ? yieldServings : 1;
  const sum = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const rows = ingredients.map((ing, index) => {
    const n = scaleNutrients(ing.snapshot.per100g, ing.grams);
    const v = { kcal: n.kcal / by, protein: n.protein / by, carbs: n.carbs / by, fat: n.fat / by };
    sum.kcal += v.kcal;
    sum.protein += v.protein;
    sum.carbs += v.carbs;
    sum.fat += v.fat;
    return { index, name: ing.snapshot.name, grams: round(ing.grams / by, 1), kcal: round(v.kcal), protein: shownGrams(v.protein), carbs: shownGrams(v.carbs), fat: shownGrams(v.fat) };
  });
  return { rows, sum };
}

export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const;

export type CalorieSplit = {
  /** kcal from the three macros (protein×4 + carbs×4 + fat×9); the percentages are shares of this. */
  kcal: number;
  protein: { grams: number; kcal: number; percent: number };
  carbs: { grams: number; kcal: number; percent: number };
  fat: { grams: number; kcal: number; percent: number };
};

/** Whole percentages that add to exactly 100 (largest remainder), or all 0 when there is nothing to share. */
function wholePercents(values: readonly number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  return floors;
}

/** "Where the calories come from": protein×4, carbs×4 and fat×9 as a share of their kcal, in whole percents that add to 100. */
export function calorieSplit(macros: { protein: number; carbs: number; fat: number }): CalorieSplit {
  const g = { protein: Math.max(0, macros.protein || 0), carbs: Math.max(0, macros.carbs || 0), fat: Math.max(0, macros.fat || 0) };
  const kcal = { protein: g.protein * KCAL_PER_G.protein, carbs: g.carbs * KCAL_PER_G.carbs, fat: g.fat * KCAL_PER_G.fat };
  const [p, c, f] = wholePercents([kcal.protein, kcal.carbs, kcal.fat]) as [number, number, number];
  return {
    kcal: round(kcal.protein + kcal.carbs + kcal.fat),
    protein: { grams: shownGrams(g.protein), kcal: round(kcal.protein), percent: p },
    carbs: { grams: shownGrams(g.carbs), kcal: round(kcal.carbs), percent: c },
    fat: { grams: shownGrams(g.fat), kcal: round(kcal.fat), percent: f },
  };
}

/**
 * The split for a recipe's Nutrition tab. The percentages come from the whole recipe's unrounded grams, so they read the
 * same per serving and for the whole recipe; the grams are those of the view asked for.
 */
export function recipeCalorieSplit(ingredients: readonly RecipeIngredient[], yieldServings: number, view: RecipeNutritionView): CalorieSplit {
  const whole = calorieSplit(nutritionSums(ingredients, yieldServings, 'recipe').sum);
  const shown = calorieSplit(nutritionSums(ingredients, yieldServings, view).sum);
  return {
    kcal: shown.kcal,
    protein: { ...shown.protein, percent: whole.protein.percent },
    carbs: { ...shown.carbs, percent: whole.carbs.percent },
    fat: { ...shown.fat, percent: whole.fat.percent },
  };
}

/** The recipe's method as numbered steps: one step per line of "How to make it", with any "1." or "-" the coach typed removed. */
export function recipeSteps(howTo: string): string[] {
  return howTo
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim())
    .filter((l) => l !== '');
}
