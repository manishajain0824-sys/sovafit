import { describe, expect, it } from 'vitest';
import {
  MAX_RECIPE_CATEGORIES,
  RECIPE_DESCRIPTION_MAX,
  RECIPE_CATEGORIES,
  RECIPE_CATEGORY_GROUPS,
  RECIPE_CATEGORY_LABELS,
  RECIPE_DIET_CATEGORIES,
  RECIPE_DISH_CATEGORIES,
  RECIPE_MEAL_CATEGORIES,
  RECIPE_PROTEIN_CATEGORIES,
  isRecipeCategory,
  isValidRecipeMinutes,
  isRecipeDescriptionValid,
  normalizeRecipeDescription,
  normalizeRecipeCategories,
  recipeCategoryGroup,
  toggleRecipeCategory,
} from '../../src/nutrition/recipe-categories';

describe('recipe categories', () => {
  it('is four groups: meal, diet, protein source, dish type', () => {
    expect(RECIPE_MEAL_CATEGORIES).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'brunch', 'pre_workout', 'post_workout']);
    expect(RECIPE_DIET_CATEGORIES).toEqual(['vegetarian', 'vegan', 'keto', 'gluten_free', 'dairy_free']);
    expect(RECIPE_PROTEIN_CATEGORIES).toEqual(['chicken', 'turkey', 'beef', 'fish', 'eggs', 'pork', 'lamb', 'shrimp_seafood', 'paneer', 'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds']);
    expect(RECIPE_DISH_CATEGORIES).toEqual(['soup', 'salad', 'pasta', 'bowl', 'wraps', 'tacos', 'burgers', 'pizza', 'shakes', 'desserts', 'sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods']);
    expect(RECIPE_CATEGORY_GROUPS.map((g) => [g.key, g.label])).toEqual([
      ['meal', 'Meal'],
      ['diet', 'Diet'],
      ['protein', 'Protein source'],
      ['dish', 'Dish type'],
    ]);
    expect(RECIPE_CATEGORIES).toEqual(RECIPE_CATEGORY_GROUPS.flatMap((g) => g.categories));
    expect(RECIPE_CATEGORIES).toHaveLength(44);
  });

  it('every category has a label and exactly one group', () => {
    for (const c of RECIPE_CATEGORIES) {
      expect(RECIPE_CATEGORY_LABELS[c]).toBeTruthy();
      expect(RECIPE_CATEGORY_GROUPS.filter((g) => (g.categories as readonly string[]).includes(c))).toHaveLength(1);
    }
    expect(RECIPE_CATEGORY_LABELS.vegetarian).toBe('Vegetarian');
    expect([RECIPE_CATEGORY_LABELS.gluten_free, RECIPE_CATEGORY_LABELS.dairy_free, RECIPE_CATEGORY_LABELS.eggs]).toEqual(['Gluten-free', 'Dairy-free', 'Eggs']);
    expect([RECIPE_CATEGORY_LABELS.breakfast, RECIPE_CATEGORY_LABELS.chicken, RECIPE_CATEGORY_LABELS.desserts]).toEqual(['Breakfast', 'Chicken', 'Desserts']);
    // MJ's words, 24 Dec 2026.
    expect(['brunch', 'pre_workout', 'post_workout', 'pork', 'lamb', 'shrimp_seafood', 'paneer', 'tofu_soy', 'lentils_beans', 'yogurt_dairy', 'protein_powder', 'nuts_seeds', 'sandwich', 'curry', 'stir_fry', 'rice_dishes', 'oats_porridge', 'eggs_omelettes', 'smoothies', 'baked_goods'].map((c) => RECIPE_CATEGORY_LABELS[c as keyof typeof RECIPE_CATEGORY_LABELS])).toEqual(['Brunch', 'Pre-workout', 'Post-workout', 'Pork', 'Lamb', 'Shrimp & seafood', 'Paneer', 'Tofu & soy', 'Lentils & beans', 'Yogurt & dairy', 'Protein powder', 'Nuts & seeds', 'Sandwich', 'Curry', 'Stir-fry', 'Rice dishes', 'Oats & porridge', 'Eggs & omelettes', 'Smoothies', 'Baked goods']);
    expect(recipeCategoryGroup('vegan')).toBe('diet');
    expect(recipeCategoryGroup('eggs')).toBe('protein');
    expect(recipeCategoryGroup('tacos')).toBe('dish');
    expect(recipeCategoryGroup('snack')).toBe('meal');
  });

  it('recognises only listed values', () => {
    expect(isRecipeCategory('vegetarian')).toBe(true);
    expect(isRecipeCategory('keto')).toBe(true);
    expect(isRecipeCategory('gluten_free')).toBe(true);
    expect(isRecipeCategory('Vegetarian')).toBe(false);
    expect(isRecipeCategory('gluten-free')).toBe(false);
    expect(isRecipeCategory('venison')).toBe(false);
    expect(isRecipeCategory(null)).toBe(false);
  });

  it('normalizes: drops unknown and duplicates, caps the count at 12', () => {
    expect(normalizeRecipeCategories(['vegetarian', 'venison', 'vegetarian', 3])).toEqual(['vegetarian']);
    expect(normalizeRecipeCategories(['dinner', 'venison', 'breakfast', 'dinner', 'keto'])).toEqual(['dinner', 'breakfast', 'keto']);
    expect(normalizeRecipeCategories(null)).toEqual([]);
    expect(MAX_RECIPE_CATEGORIES).toBe(12);
    expect(normalizeRecipeCategories(RECIPE_CATEGORIES)).toEqual(RECIPE_CATEGORIES.slice(0, 12));
  });

  it('accepts whole minutes 0 to 1440 only', () => {
    expect([0, 5, 1440].every(isValidRecipeMinutes)).toBe(true);
    expect([-1, 1441, 1.5, '5', null, NaN].some(isValidRecipeMinutes)).toBe(false);
  });
});

describe('recipe description', () => {
  it('trims and turns blank into null', () => {
    expect(normalizeRecipeDescription('  Creamy oats.  ')).toBe('Creamy oats.');
    expect(normalizeRecipeDescription('   ')).toBeNull();
    expect(normalizeRecipeDescription(null)).toBeNull();
    expect(normalizeRecipeDescription(undefined)).toBeNull();
  });
  it('allows up to 500 characters after trimming', () => {
    expect(RECIPE_DESCRIPTION_MAX).toBe(500);
    expect(isRecipeDescriptionValid('x'.repeat(500))).toBe(true);
    expect(isRecipeDescriptionValid(` ${'x'.repeat(500)} `)).toBe(true);
    expect(isRecipeDescriptionValid('x'.repeat(501))).toBe(false);
    expect(isRecipeDescriptionValid('')).toBe(true);
  });
  it('counts characters like Postgres, not UTF-16 units', () => {
    expect(isRecipeDescriptionValid('🥣'.repeat(500))).toBe(true);
  });
});

describe('toggleRecipeCategory (the editor)', () => {
  const twelve = RECIPE_CATEGORIES.slice(0, MAX_RECIPE_CATEGORIES);
  it('adds and takes off', () => {
    expect(toggleRecipeCategory(['soup'], 'vegan')).toEqual(['soup', 'vegan']);
    expect(toggleRecipeCategory(['soup', 'vegan'], 'soup')).toEqual(['vegan']);
  });
  it('does not take a 13th, but still takes one off a full recipe', () => {
    const next = RECIPE_CATEGORIES[MAX_RECIPE_CATEGORIES];
    expect(toggleRecipeCategory(twelve, next)).toEqual(twelve);
    expect(toggleRecipeCategory(twelve, twelve[0]!)).toEqual(twelve.slice(1));
  });
});
