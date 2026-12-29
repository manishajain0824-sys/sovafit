// Recipe filters (N2 PR7, reused by N4 Pick your meals). Category groups come from the recipe's categories
// (recipe-categories.ts); quick picks are derived (not stored): High protein = HIGH_PROTEIN_G+, Under 500 kcal =
// UNDER_KCAL or less, Low carb = LOW_CARB_G of carbs or less (all per serving), and the time picks use prep + cook minutes (a recipe with neither never matches a time pick). The four numbers are per
// serving. Pure, so it is unit tested. An untouched range is "Any" and is not counted.
// Combining: quick picks and diets must all hold ("and": they are constraints; vegan counts as vegetarian); protein
// source, meal and dish type are any-of within the group; the groups combine with "and".
import {
  RECIPE_DIET_CATEGORIES,
  RECIPE_DISH_CATEGORIES,
  RECIPE_MEAL_CATEGORIES,
  RECIPE_PROTEIN_CATEGORIES,
  RECIPE_CATEGORY_LABELS,
  recipeCategoryGroup,
  type RecipeCategory,
  type RecipeDietCategory,
  type RecipeDishCategory,
  type RecipeMealCategory,
  type RecipeProteinCategory,
} from './recipe-categories';
import type { MealMacros } from '../food/food';

export const FILTER_DIETS = RECIPE_DIET_CATEGORIES;
export const FILTER_PROTEINS = RECIPE_PROTEIN_CATEGORIES;
export const FILTER_MEALS = RECIPE_MEAL_CATEGORIES;
export const FILTER_DISHES = RECIPE_DISH_CATEGORIES;
export type FilterDiet = RecipeDietCategory;
export type FilterProtein = RecipeProteinCategory;
export type FilterMeal = RecipeMealCategory;
export type FilterDish = RecipeDishCategory;

export const FILTER_QUICK_PICKS = ['high_protein', 'under_500', 'low_carb', 'max_15_min', 'max_30_min'] as const;
export type QuickPick = (typeof FILTER_QUICK_PICKS)[number];
export const QUICK_PICK_LABELS: Record<QuickPick, string> = {
  high_protein: 'High protein',
  under_500: 'Under 500 kcal',
  low_carb: 'Low carb',
  max_15_min: '15 min or less',
  max_30_min: '30 min or less',
};
/** High protein: at least this many grams per serving. */
export const HIGH_PROTEIN_G = 30;
/** Under 500 kcal: this many calories or less. */
export const UNDER_KCAL = 500;
/** Low carb: this many grams of carbs or less. */
export const LOW_CARB_G = 20;
/** The quick picks that go by numbers (also the coach meal chips, meal-search.ts). A missing number never matches. */
export const NUMBER_PICK_TESTS = {
  high_protein: (m: MealMacros) => m.protein !== null && m.protein >= HIGH_PROTEIN_G,
  under_500: (m: MealMacros) => m.calories !== null && m.calories <= UNDER_KCAL,
  low_carb: (m: MealMacros) => m.carbs !== null && m.carbs <= LOW_CARB_G,
} satisfies Partial<Record<QuickPick, (m: MealMacros) => boolean>>;
type TimePick = Exclude<QuickPick, keyof typeof NUMBER_PICK_TESTS>;
const QUICK_MAX_MINUTES: Record<TimePick, number> = { max_15_min: 15, max_30_min: 30 };
const isTimePick = (q: QuickPick): q is TimePick => q in QUICK_MAX_MINUTES;

export const FILTER_MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;
export type FilterMacro = (typeof FILTER_MACROS)[number];
export type FilterRange = { min: number | null; max: number | null };

/** The ends and step of each slider. A thumb at an end means "no limit" on that side. */
export const FILTER_BOUNDS: Record<FilterMacro, { min: number; max: number; step: number; label: string; unit: string }> = {
  kcal: { min: 0, max: 1000, step: 50, label: 'Calories', unit: 'kcal' },
  protein: { min: 0, max: 80, step: 5, label: 'Protein', unit: 'g' },
  carbs: { min: 0, max: 150, step: 5, label: 'Carbs', unit: 'g' },
  fat: { min: 0, max: 80, step: 5, label: 'Fat', unit: 'g' },
};

export type RecipeFilters = {
  quick: QuickPick[];
  diets: FilterDiet[];
  proteins: FilterProtein[];
  meals: FilterMeal[];
  dishes: FilterDish[];
  ranges: Record<FilterMacro, FilterRange>;
};

export const NO_RECIPE_FILTERS: RecipeFilters = {
  quick: [],
  diets: [],
  proteins: [],
  meals: [],
  dishes: [],
  ranges: { kcal: { min: null, max: null }, protein: { min: null, max: null }, carbs: { min: null, max: null }, fat: { min: null, max: null } },
};

export type FilterableRecipe = {
  categories: readonly RecipeCategory[];
  perServing: { kcal: number; protein: number; carbs: number; fat: number };
  prepMinutes: number | null;
  cookMinutes: number | null;
};

/** Prep + cook minutes; a missing one counts as 0; null when neither is set. */
export function recipeTotalMinutes(r: { prepMinutes: number | null; cookMinutes: number | null }): number | null {
  if (r.prepMinutes === null && r.cookMinutes === null) return null;
  return (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0);
}

function matchesQuick(r: FilterableRecipe, q: QuickPick): boolean {
  if (!isTimePick(q)) return NUMBER_PICK_TESTS[q]({ ...r.perServing, calories: r.perServing.kcal });
  const total = recipeTotalMinutes(r);
  return total !== null && total <= QUICK_MAX_MINUTES[q];
}

/** Every moved slider holds; a number that is missing is outside any range. */
function inRanges(f: RecipeFilters, value: (k: FilterMacro) => number | null): boolean {
  return FILTER_MACROS.every((k) => {
    const { min, max } = f.ranges[k];
    if (min === null && max === null) return true;
    const v = value(k);
    return v !== null && (min === null || v >= min) && (max === null || v <= max);
  });
}

/** Vegan recipes count as vegetarian. */
const hasDiet = (cats: readonly RecipeCategory[], d: FilterDiet) => cats.includes(d) || (d === 'vegetarian' && cats.includes('vegan'));

const toggle = <T>(list: readonly T[], v: T, order: readonly T[]): T[] => order.filter((x) => (x === v ? !list.includes(x) : list.includes(x)));

export const toggleFilterProtein = (f: RecipeFilters, p: FilterProtein): RecipeFilters => ({ ...f, proteins: toggle(f.proteins, p, FILTER_PROTEINS) });
export const toggleFilterMeal = (f: RecipeFilters, m: FilterMeal): RecipeFilters => ({ ...f, meals: toggle(f.meals, m, FILTER_MEALS) });
export const toggleFilterDiet = (f: RecipeFilters, d: FilterDiet): RecipeFilters => ({ ...f, diets: toggle(f.diets, d, FILTER_DIETS) });
export const toggleFilterDish = (f: RecipeFilters, d: FilterDish): RecipeFilters => ({ ...f, dishes: toggle(f.dishes, d, FILTER_DISHES) });
export const toggleQuickPick = (f: RecipeFilters, q: QuickPick): RecipeFilters => ({ ...f, quick: toggle(f.quick, q, FILTER_QUICK_PICKS) });

/** Toggles any category in its own group (diet, protein source, meal or dish type). */
export function toggleFilterCategory(f: RecipeFilters, c: RecipeCategory): RecipeFilters {
  switch (recipeCategoryGroup(c)) {
    case 'diet':
      return toggleFilterDiet(f, c as FilterDiet);
    case 'protein':
      return toggleFilterProtein(f, c as FilterProtein);
    case 'meal':
      return toggleFilterMeal(f, c as FilterMeal);
    case 'dish':
      return toggleFilterDish(f, c as FilterDish);
  }
}

/** Sets one range from the two thumbs (any order; null = open). A thumb at its end is open too. */
export function setFilterRange(f: RecipeFilters, key: FilterMacro, a: number | null, b: number | null): RecipeFilters {
  const bounds = FILTER_BOUNDS[key];
  const both = a !== null && b !== null;
  const lo = both ? Math.min(a, b) : a;
  const hi = both ? Math.max(a, b) : b;
  return { ...f, ranges: { ...f.ranges, [key]: { min: lo === null || lo <= bounds.min ? null : lo, max: hi === null || hi >= bounds.max ? null : hi } } };
}

const rangeActive = (r: FilterRange) => r.min !== null || r.max !== null;

export function activeFilterCount(f: RecipeFilters): number {
  return f.quick.length + f.diets.length + f.proteins.length + f.meals.length + f.dishes.length + FILTER_MACROS.filter((k) => rangeActive(f.ranges[k])).length;
}

export function filterRecipes<T extends FilterableRecipe>(list: readonly T[], f: RecipeFilters): T[] {
  return list.filter((r) => {
    if (!f.quick.every((q) => matchesQuick(r, q))) return false;
    if (!f.diets.every((d) => hasDiet(r.categories, d))) return false;
    if (f.dishes.length > 0 && !f.dishes.some((d) => r.categories.includes(d))) return false;
    if (f.proteins.length > 0 && !f.proteins.some((p) => r.categories.includes(p))) return false;
    if (f.meals.length > 0 && !f.meals.some((m) => r.categories.includes(m))) return false;
    return inRanges(f, (k) => r.perServing[k]);
  });
}

/**
 * The coach's list: the sheet's category groups only, combined as above. Its items carry no per-serving numbers or
 * times, so quick picks and ranges don't apply; an item with no categories (a quick recipe) drops out once one is picked.
 */
export function filterByCategories<T extends { categories: readonly RecipeCategory[] }>(list: readonly T[], f: RecipeFilters): T[] {
  const none = { perServing: { kcal: 0, protein: 0, carbs: 0, fat: 0 }, prepMinutes: null, cookMinutes: null };
  const picks: RecipeFilters = { ...NO_RECIPE_FILTERS, meals: f.meals, diets: f.diets, proteins: f.proteins, dishes: f.dishes };
  return filterRecipes(list.map((item) => ({ ...none, categories: item.categories, item })), picks).map((r) => r.item);
}

/** The coach's removable pills, in the order of the coach's sheet: meal, diet, protein source, dish type. */
export function categoryFilterPills(f: RecipeFilters): { key: string; label: string }[] {
  const order = ['meal', 'diet', 'protein', 'dish'];
  const rank = (key: string) => order.indexOf(key.split(':')[0]!);
  return activeFilterPills(f).filter((p) => rank(p.key) >= 0).sort((a, b) => rank(a.key) - rank(b.key));
}

/** The sheet's main button: "Show 1 recipe", "Show 5 recipes". */
export const showRecipesLabel = (n: number): string => `Show ${n} ${n === 1 ? 'recipe' : 'recipes'}`;

/**
 * The same filters on coach Meals. A Meal has numbers (any may be missing) but no categories and no times, so a
 * category or time filter drops every Meal; a number pick or slider needs that number.
 */
export function filterMeals<M extends { macros: MealMacros }>(meals: readonly M[], f: RecipeFilters): M[] {
  if (f.diets.length + f.proteins.length + f.meals.length + f.dishes.length > 0 || f.quick.some(isTimePick)) return [];
  return meals.filter(
    ({ macros }) =>
      f.quick.every((q) => !isTimePick(q) && NUMBER_PICK_TESTS[q](macros)) && inRanges(f, (k) => (k === 'kcal' ? macros.calories : macros[k])),
  );
}

/** "Any", "Up to 650 kcal", "30 g or more", "10 to 20 g", "40 g" (the sheet's line under each slider). */
export function rangeSummary(key: FilterMacro, r: FilterRange): string {
  const u = FILTER_BOUNDS[key].unit;
  if (r.min === null && r.max === null) return 'Any';
  if (r.min === null) return `Up to ${r.max} ${u}`;
  if (r.max === null) return `${r.min} ${u} or more`;
  if (r.min === r.max) return `${r.min} ${u}`;
  return `${r.min} to ${r.max} ${u}`;
}

function rangePill(key: FilterMacro, r: FilterRange): string {
  const u = FILTER_BOUNDS[key].unit;
  const what = key === 'kcal' ? '' : ` ${FILTER_BOUNDS[key].label.toLowerCase()}`;
  if (r.min === null) return `Up to ${r.max} ${u}${what}`;
  if (r.max === null) return key === 'kcal' ? `${r.min}+ kcal` : `${FILTER_BOUNDS[key].label} ${r.min} ${u}+`;
  if (r.min === r.max) return `${r.min} ${u}${what}`;
  return `${r.min}–${r.max} ${u}${what}`;
}

/** One removable pill per active filter, in sheet order: quick picks, diets, sources, meals, dish types, then the numbers. */
export function activeFilterPills(f: RecipeFilters): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  for (const q of f.quick) out.push({ key: `quick:${q}`, label: QUICK_PICK_LABELS[q] });
  for (const d of f.diets) out.push({ key: `diet:${d}`, label: RECIPE_CATEGORY_LABELS[d] });
  for (const p of f.proteins) out.push({ key: `protein:${p}`, label: RECIPE_CATEGORY_LABELS[p] });
  for (const m of f.meals) out.push({ key: `meal:${m}`, label: RECIPE_CATEGORY_LABELS[m] });
  for (const d of f.dishes) out.push({ key: `dish:${d}`, label: RECIPE_CATEGORY_LABELS[d] });
  for (const k of FILTER_MACROS) if (rangeActive(f.ranges[k])) out.push({ key: `range:${k}`, label: rangePill(k, f.ranges[k]) });
  return out;
}

/** Removes the filter a pill stands for (an unknown key changes nothing). */
export function clearFilterPill(f: RecipeFilters, key: string): RecipeFilters {
  const [kind, id] = key.split(':');
  if (kind === 'quick') return { ...f, quick: f.quick.filter((q) => q !== id) };
  if (kind === 'diet') return { ...f, diets: f.diets.filter((d) => d !== id) };
  if (kind === 'dish') return { ...f, dishes: f.dishes.filter((d) => d !== id) };
  if (kind === 'protein') return { ...f, proteins: f.proteins.filter((p) => p !== id) };
  if (kind === 'meal') return { ...f, meals: f.meals.filter((m) => m !== id) };
  if (kind === 'range' && (FILTER_MACROS as readonly string[]).includes(id!)) return { ...f, ranges: { ...f.ranges, [id as FilterMacro]: { min: null, max: null } } };
  return f;
}
