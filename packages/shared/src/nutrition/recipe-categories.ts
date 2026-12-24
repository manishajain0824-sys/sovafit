// Recipe categories in four groups: meal of the day, diet, protein source, dish type. The allowed values (and the max)
// are mirrored in the recipes table check and save_recipe (latest: supabase/migrations/20261224100000_recipe_list_additions.sql): to
// add one, add it to its group here with a label and in both SQL lists, in a new migration.
export const RECIPE_MEAL_CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack', 'brunch', 'pre_workout', 'post_workout'] as const;
export const RECIPE_DIET_CATEGORIES = ['vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free'] as const;
export const RECIPE_PROTEIN_CATEGORIES = ['chicken', 'turkey', 'beef', 'fish', 'eggs', 'pork', 'lamb', 'shrimp_seafood', 'paneer', 'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds'] as const;
export const RECIPE_DISH_CATEGORIES = [
  'soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza', 'shakes', 'desserts',
  'sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods',
] as const;

/** Every category, group by group (meal, diet, protein, dish). */
export const RECIPE_CATEGORIES = [...RECIPE_MEAL_CATEGORIES, ...RECIPE_DIET_CATEGORIES, ...RECIPE_PROTEIN_CATEGORIES, ...RECIPE_DISH_CATEGORIES] as const;

export type RecipeCategory = (typeof RECIPE_CATEGORIES)[number];
export type RecipeMealCategory = (typeof RECIPE_MEAL_CATEGORIES)[number];
export type RecipeDietCategory = (typeof RECIPE_DIET_CATEGORIES)[number];
export type RecipeProteinCategory = (typeof RECIPE_PROTEIN_CATEGORIES)[number];
export type RecipeDishCategory = (typeof RECIPE_DISH_CATEGORIES)[number];

export type RecipeCategoryGroupKey = 'meal' | 'diet' | 'protein' | 'dish';

export const RECIPE_CATEGORY_GROUPS: readonly { key: RecipeCategoryGroupKey; label: string; categories: readonly RecipeCategory[] }[] = [
  { key: 'meal', label: 'Meal', categories: RECIPE_MEAL_CATEGORIES },
  { key: 'diet', label: 'Diet', categories: RECIPE_DIET_CATEGORIES },
  { key: 'protein', label: 'Protein source', categories: RECIPE_PROTEIN_CATEGORIES },
  { key: 'dish', label: 'Dish type', categories: RECIPE_DISH_CATEGORIES },
];

export const RECIPE_CATEGORY_LABELS: Record<RecipeCategory, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
  brunch: 'Brunch',
  pre_workout: 'Pre-workout',
  post_workout: 'Post-workout',
  vegetarian: 'Vegetarian',
  vegan: 'Vegan',
  keto: 'Keto',
  gluten_free: 'Gluten-free',
  dairy_free: 'Dairy-free',
  chicken: 'Chicken',
  turkey: 'Turkey',
  beef: 'Beef',
  fish: 'Fish',
  eggs: 'Eggs',
  pork: 'Pork',
  lamb: 'Lamb',
  shrimp_seafood: 'Shrimp & seafood',
  paneer: 'Paneer',
  tofu_soy: 'Tofu & soy',
  lentils_beans: 'Lentils & beans',
  yogurt_dairy: 'Yogurt & dairy',
  protein_powder: 'Protein powder',
  nuts_seeds: 'Nuts & seeds',
  soup: 'Soup',
  salad: 'Salad',
  pasta: 'Pasta',
  bowl: 'Bowl',
  wraps: 'Wraps',
  tacos: 'Tacos',
  burgers: 'Burgers',
  pizza: 'Pizza',
  shakes: 'Shakes',
  desserts: 'Desserts',
  sandwich: 'Sandwich',
  curry: 'Curry',
  stir_fry: 'Stir-fry',
  rice_dishes: 'Rice dishes',
  oats_porridge: 'Oats & porridge',
  eggs_omelettes: 'Eggs & omelettes',
  smoothies: 'Smoothies',
  baked_goods: 'Baked goods',
};

export const MAX_RECIPE_CATEGORIES = 12;

// Prep and cook time limits (whole minutes, one day).
export const MAX_RECIPE_MINUTES = 1440;

// Optional recipe description (recipes.description and save_recipe: trimmed, blank = none, up to 500 characters).
export const RECIPE_DESCRIPTION_MAX = 500;

/** The description as save_recipe stores it: trimmed, null when blank. Length is not checked here. */
export function normalizeRecipeDescription(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/** True when the trimmed description fits (blank counts as none, which fits). Counts code points, like Postgres char_length. */
export function isRecipeDescriptionValid(value: string | null | undefined): boolean {
  const normalized = normalizeRecipeDescription(value);
  return normalized === null || Array.from(normalized).length <= RECIPE_DESCRIPTION_MAX;
}

export function isRecipeCategory(value: unknown): value is RecipeCategory {
  return typeof value === 'string' && (RECIPE_CATEGORIES as readonly string[]).includes(value);
}

/** The group a category belongs to. */
export function recipeCategoryGroup(c: RecipeCategory): RecipeCategoryGroupKey {
  return RECIPE_CATEGORY_GROUPS.find((g) => g.categories.includes(c))!.key;
}

// Keeps known categories only, drops duplicates, caps at MAX_RECIPE_CATEGORIES (list order is kept).
export function normalizeRecipeCategories(values: readonly unknown[] | null | undefined): RecipeCategory[] {
  const out: RecipeCategory[] = [];
  for (const v of values ?? []) {
    if (isRecipeCategory(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, MAX_RECIPE_CATEGORIES);
}

/** The editor's picker: takes a category off, or adds it unless the recipe already has MAX_RECIPE_CATEGORIES. */
export function toggleRecipeCategory(selected: readonly RecipeCategory[], c: RecipeCategory): RecipeCategory[] {
  if (selected.includes(c)) return selected.filter((x) => x !== c);
  return selected.length >= MAX_RECIPE_CATEGORIES ? [...selected] : [...selected, c];
}

export function isValidRecipeMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_RECIPE_MINUTES;
}
