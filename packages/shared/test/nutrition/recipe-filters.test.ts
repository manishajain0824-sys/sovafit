import { describe, expect, it } from 'vitest';
import {
  FILTER_DIETS,
  FILTER_DISHES,
  FILTER_MEALS,
  FILTER_PROTEINS,
  FILTER_QUICK_PICKS,
  HIGH_PROTEIN_G,
  LOW_CARB_G,
  UNDER_KCAL,
  QUICK_PICK_LABELS,
  FILTER_BOUNDS,
  NO_RECIPE_FILTERS,
  activeFilterCount,
  activeFilterPills,
  clearFilterPill,
  filterRecipes,
  rangeSummary,
  recipeTotalMinutes,
  setFilterRange,
  toggleFilterCategory,
  toggleFilterDiet,
  toggleFilterDish,
  toggleFilterMeal,
  toggleFilterProtein,
  toggleQuickPick,
  type FilterableRecipe,
} from '../../src/nutrition/recipe-filters';

const r = (
  name: string,
  categories: FilterableRecipe['categories'],
  kcal: number,
  protein: number,
  carbs = 50,
  fat = 15,
  prepMinutes: number | null = null,
  cookMinutes: number | null = null,
): FilterableRecipe & { name: string } => ({
  name,
  categories,
  perServing: { kcal, protein, carbs, fat },
  prepMinutes,
  cookMinutes,
});
const SCAMPI = r('Scampi', ['chicken', 'dinner'], 490, 43, 55, 12);
const SALMON = r('Salmon', ['fish', 'dinner'], 620, 42, 58, 24);
const OATS = r('Oats', ['vegetarian', 'breakfast'], 350, 12, 60, 8);
const ROAST = r('Roast', ['chicken', 'dinner'], 650, 47, 60, 24);
const PLAIN = r('Plain', [], 400, 20);
const ALL = [SCAMPI, SALMON, OATS, ROAST, PLAIN];
const names = (l: readonly { name: string }[]) => l.map((x) => x.name);

describe('recipe filters', () => {
  it('lists the quick picks and the four category groups', () => {
    expect(FILTER_QUICK_PICKS).toEqual(['high_protein', 'under_500', 'low_carb', 'max_15_min', 'max_30_min']);
    expect(FILTER_QUICK_PICKS.map((q) => QUICK_PICK_LABELS[q])).toEqual(['High protein', 'Under 500 kcal', 'Low carb', '15 min or less', '30 min or less']);
    expect([HIGH_PROTEIN_G, UNDER_KCAL, LOW_CARB_G]).toEqual([30, 500, 20]);
    expect(FILTER_DIETS).toEqual(['vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free']);
    expect(FILTER_PROTEINS).toEqual(['chicken', 'turkey', 'beef', 'fish', 'eggs', 'pork', 'lamb', 'shrimp_seafood', 'paneer', 'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds']);
    expect(FILTER_MEALS).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'brunch', 'pre_workout', 'post_workout']);
    expect(FILTER_DISHES).toEqual(['soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza', 'shakes', 'desserts', 'sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods']);
    // The former one-tap pills beside the Filters button are all sheet tiles.
    expect([...FILTER_DIETS, ...FILTER_PROTEINS]).toEqual(expect.arrayContaining(['vegetarian', 'chicken', 'turkey', 'beef', 'fish']));
  });

  it('untouched filters keep everything and count nothing', () => {
    expect(names(filterRecipes(ALL, NO_RECIPE_FILTERS))).toEqual(names(ALL));
    expect(activeFilterCount(NO_RECIPE_FILTERS)).toBe(0);
    expect(activeFilterPills(NO_RECIPE_FILTERS)).toEqual([]);
  });

  it('protein sources are any-of (chicken or fish)', () => {
    let f = toggleFilterProtein(NO_RECIPE_FILTERS, 'chicken');
    expect(names(filterRecipes(ALL, f))).toEqual(['Scampi', 'Roast']);
    f = toggleFilterProtein(f, 'fish');
    expect(names(filterRecipes(ALL, f))).toEqual(['Scampi', 'Salmon', 'Roast']);
    f = toggleFilterProtein(toggleFilterProtein(f, 'fish'), 'chicken');
    expect(f.proteins).toEqual([]);
  });

  it('meals are any-of and combine with protein (and)', () => {
    let f = toggleFilterMeal(NO_RECIPE_FILTERS, 'breakfast');
    expect(names(filterRecipes(ALL, f))).toEqual(['Oats']);
    f = toggleFilterMeal(toggleFilterMeal(f, 'breakfast'), 'dinner');
    f = toggleFilterProtein(f, 'fish');
    expect(names(filterRecipes(ALL, f))).toEqual(['Salmon']);
  });

  it('min and max are inclusive, per serving, and either may be open', () => {
    expect(names(filterRecipes(ALL, setFilterRange(NO_RECIPE_FILTERS, 'kcal', null, 490)))).toEqual(['Scampi', 'Oats', 'Plain']);
    expect(names(filterRecipes(ALL, setFilterRange(NO_RECIPE_FILTERS, 'protein', 43, null)))).toEqual(['Scampi', 'Roast']);
    expect(names(filterRecipes(ALL, setFilterRange(NO_RECIPE_FILTERS, 'fat', 8, 12)))).toEqual(['Scampi', 'Oats']);
    expect(names(filterRecipes(ALL, setFilterRange(NO_RECIPE_FILTERS, 'carbs', 56, 59)))).toEqual(['Salmon']);
  });

  it('a range at the slider ends is "Any" and is not counted', () => {
    const b = FILTER_BOUNDS.kcal;
    const f = setFilterRange(NO_RECIPE_FILTERS, 'kcal', b.min, b.max);
    expect(f.ranges.kcal).toEqual({ min: null, max: null });
    expect(activeFilterCount(f)).toBe(0);
    expect(setFilterRange(NO_RECIPE_FILTERS, 'kcal', b.min, 650).ranges.kcal).toEqual({ min: null, max: 650 });
    expect(setFilterRange(NO_RECIPE_FILTERS, 'kcal', 700, 300).ranges.kcal).toEqual({ min: 300, max: 700 });
  });

  it('counts each picked source, meal and moved range once (the mockup: Chicken, up to 650 kcal, 30 g+ = 3)', () => {
    let f = toggleFilterProtein(NO_RECIPE_FILTERS, 'chicken');
    f = setFilterRange(f, 'kcal', 0, 650);
    f = setFilterRange(f, 'protein', 30, FILTER_BOUNDS.protein.max);
    expect(activeFilterCount(f)).toBe(3);
    expect(names(filterRecipes(ALL, f))).toEqual(['Scampi', 'Roast']);
    f = toggleFilterMeal(f, 'dinner');
    expect(activeFilterCount(f)).toBe(4);
  });

  it('pills read like the mockup and each one clears itself', () => {
    let f = toggleFilterProtein(NO_RECIPE_FILTERS, 'chicken');
    f = setFilterRange(f, 'kcal', 0, 650);
    f = setFilterRange(f, 'protein', 30, FILTER_BOUNDS.protein.max);
    f = toggleFilterMeal(f, 'snack');
    expect(activeFilterPills(f)).toEqual([
      { key: 'protein:chicken', label: 'Chicken' },
      { key: 'meal:snack', label: 'Snack' },
      { key: 'range:kcal', label: 'Up to 650 kcal' },
      { key: 'range:protein', label: 'Protein 30 g+' },
    ]);
    for (const p of activeFilterPills(f)) f = clearFilterPill(f, p.key);
    expect(f).toEqual(NO_RECIPE_FILTERS);
    expect(clearFilterPill(f, 'nonsense')).toEqual(NO_RECIPE_FILTERS);
  });

  it('range words: Any, up to, or more, and between', () => {
    expect(rangeSummary('kcal', { min: null, max: null })).toBe('Any');
    expect(rangeSummary('kcal', { min: null, max: 650 })).toBe('Up to 650 kcal');
    expect(rangeSummary('protein', { min: 30, max: null })).toBe('30 g or more');
    expect(rangeSummary('fat', { min: 10, max: 20 })).toBe('10 to 20 g');
    expect(rangeSummary('carbs', { min: 40, max: 40 })).toBe('40 g');
  });

  it('diets must all hold (and); vegan counts as vegetarian, not the other way round', () => {
    const VEGAN = r('Vegan', ['vegan', 'gluten_free', 'bowl'], 400, 18);
    const VEG_GF = r('VegGF', ['vegetarian', 'gluten_free', 'salad'], 300, 10);
    const list = [...ALL, VEGAN, VEG_GF];
    let f = toggleFilterDiet(NO_RECIPE_FILTERS, 'vegetarian');
    expect(names(filterRecipes(list, f))).toEqual(['Oats', 'Vegan', 'VegGF']);
    expect(names(filterRecipes(list, toggleFilterDiet(NO_RECIPE_FILTERS, 'vegan')))).toEqual(['Vegan']);
    f = toggleFilterDiet(f, 'gluten_free');
    expect(f.diets).toEqual(['vegetarian', 'gluten_free']);
    expect(names(filterRecipes(list, f))).toEqual(['Vegan', 'VegGF']);
    expect(names(filterRecipes(list, toggleFilterDiet(f, 'keto')))).toEqual([]);
  });

  it('dish types are any-of and combine with the other groups', () => {
    const SOUP = r('Soup', ['soup', 'vegetarian', 'lunch'], 250, 9);
    const TACOS = r('Tacos', ['tacos', 'beef', 'dinner'], 600, 35);
    const list = [...ALL, SOUP, TACOS];
    let f = toggleFilterDish(NO_RECIPE_FILTERS, 'soup');
    expect(names(filterRecipes(list, f))).toEqual(['Soup']);
    f = toggleFilterDish(f, 'tacos');
    expect(names(filterRecipes(list, f))).toEqual(['Soup', 'Tacos']);
    expect(names(filterRecipes(list, toggleFilterDiet(f, 'vegetarian')))).toEqual(['Soup']);
    expect(names(filterRecipes(list, toggleFilterProtein(f, 'beef')))).toEqual(['Tacos']);
  });

  it('eggs is a protein source', () => {
    const OMELETTE = r('Omelette', ['eggs', 'vegetarian', 'breakfast'], 320, 24);
    expect(names(filterRecipes([...ALL, OMELETTE], toggleFilterProtein(NO_RECIPE_FILTERS, 'eggs')))).toEqual(['Omelette']);
  });

  it('total minutes: prep + cook, a missing one counts as 0, none at all is unknown', () => {
    expect(recipeTotalMinutes({ prepMinutes: 10, cookMinutes: 5 })).toBe(15);
    expect(recipeTotalMinutes({ prepMinutes: null, cookMinutes: 20 })).toBe(20);
    expect(recipeTotalMinutes({ prepMinutes: 0, cookMinutes: null })).toBe(0);
    expect(recipeTotalMinutes({ prepMinutes: null, cookMinutes: null })).toBeNull();
  });

  it('quick picks: high protein is 30 g+ a serving, times use prep + cook, no times never match', () => {
    const FAST = r('Fast', ['chicken'], 400, 30, 40, 10, 5, 10);
    const MID = r('Mid', ['fish'], 500, 29.9, 40, 10, 10, 20);
    const SLOW = r('Slow', ['beef'], 700, 50, 40, 10, 20, 90);
    const NOTIME = r('NoTime', ['beef'], 600, 45);
    const COOKONLY = r('CookOnly', [], 300, 5, 40, 10, null, 12);
    const list = [FAST, MID, SLOW, NOTIME, COOKONLY];
    expect(names(filterRecipes(list, toggleQuickPick(NO_RECIPE_FILTERS, 'high_protein')))).toEqual(['Fast', 'Slow', 'NoTime']);
    expect(names(filterRecipes(list, toggleQuickPick(NO_RECIPE_FILTERS, 'max_15_min')))).toEqual(['Fast', 'CookOnly']);
    expect(names(filterRecipes(list, toggleQuickPick(NO_RECIPE_FILTERS, 'max_30_min')))).toEqual(['Fast', 'Mid', 'CookOnly']);
    // Quick picks all hold (and): high protein and 30 min or less.
    const f = toggleQuickPick(toggleQuickPick(NO_RECIPE_FILTERS, 'max_30_min'), 'high_protein');
    expect(f.quick).toEqual(['high_protein', 'max_30_min']);
    expect(names(filterRecipes(list, f))).toEqual(['Fast']);
    expect(activeFilterCount(f)).toBe(2);
    expect(toggleQuickPick(f, 'high_protein').quick).toEqual(['max_30_min']);
  });

  it('quick picks: under 500 kcal is 500 or less, low carb is 20 g or less a serving', () => {
    const AT = r('At', [], 500, 10, 20);
    const OVER = r('Over', [], 501, 10, 20.1);
    const LOW = r('Low', [], 200, 10, 0);
    const list = [AT, OVER, LOW];
    const under = toggleQuickPick(NO_RECIPE_FILTERS, 'under_500');
    expect(names(filterRecipes(list, under))).toEqual(['At', 'Low']);
    expect(names(filterRecipes(list, toggleQuickPick(NO_RECIPE_FILTERS, 'low_carb')))).toEqual(['At', 'Low']);
    // They all hold together, and keep the sheet's order in the pills.
    const f = toggleQuickPick(toggleQuickPick(under, 'low_carb'), 'high_protein');
    expect(f.quick).toEqual(['high_protein', 'under_500', 'low_carb']);
    expect(names(filterRecipes(list, f))).toEqual([]);
    expect(activeFilterCount(f)).toBe(3);
    expect(activeFilterPills(f).map((p) => p.label)).toEqual(['High protein', 'Under 500 kcal', 'Low carb']);
    expect(clearFilterPill(f, 'quick:low_carb').quick).toEqual(['high_protein', 'under_500']);
  });

  it('toggleFilterCategory puts any category in its own group', () => {
    let f = toggleFilterCategory(NO_RECIPE_FILTERS, 'vegetarian');
    f = toggleFilterCategory(f, 'chicken');
    f = toggleFilterCategory(f, 'dinner');
    f = toggleFilterCategory(f, 'wraps');
    expect([f.diets, f.proteins, f.meals, f.dishes]).toEqual([['vegetarian'], ['chicken'], ['dinner'], ['wraps']]);
    expect(toggleFilterCategory(f, 'vegetarian').diets).toEqual([]);
  });

  it('pills cover every group in sheet order, use the labels, and each clears itself', () => {
    let f = toggleQuickPick(NO_RECIPE_FILTERS, 'max_15_min');
    f = toggleFilterDiet(f, 'gluten_free');
    f = toggleFilterProtein(f, 'eggs');
    f = toggleFilterMeal(f, 'breakfast');
    f = toggleFilterDish(f, 'shakes');
    f = setFilterRange(f, 'kcal', 0, 650);
    expect(activeFilterPills(f)).toEqual([
      { key: 'quick:max_15_min', label: '15 min or less' },
      { key: 'diet:gluten_free', label: 'Gluten-free' },
      { key: 'protein:eggs', label: 'Eggs' },
      { key: 'meal:breakfast', label: 'Breakfast' },
      { key: 'dish:shakes', label: 'Shakes' },
      { key: 'range:kcal', label: 'Up to 650 kcal' },
    ]);
    expect(activeFilterCount(f)).toBe(6);
    for (const p of activeFilterPills(f)) f = clearFilterPill(f, p.key);
    expect(f).toEqual(NO_RECIPE_FILTERS);
  });

  it('does not change the list it is given', () => {
    const copy = [...ALL];
    filterRecipes(ALL, toggleFilterProtein(NO_RECIPE_FILTERS, 'fish'));
    expect(ALL).toEqual(copy);
  });
});
