import { describe, expect, it } from 'vitest';
import { mergeShoppingLines, planShoppingLines, shoppingFromText, shoppingLineKey, SHOPPING_LIMITS, type ShoppingMeal, type ShoppingRecipe } from '../../src/food/shopping-list';
import { addedToast, entryButtonState, openCount, recipeEntryKeys, recipeEntryMeals, recipeListTarget } from '../../src/food/shopping-recipes';

const book = [
  { recipeId: 'r1', versionId: 'v1', name: 'Breakfast Sandwich' },
  { recipeId: 'r2', versionId: 'v2', name: 'Green Bowl' },
];
const recipes: Record<string, ShoppingRecipe> = {
  v1: { totalGrams: 600, yieldServings: 2, ingredients: [{ name: 'Spinach', grams: 100 }, { name: 'Eggs', grams: 200 }] },
  v2: { totalGrams: 300, yieldServings: 1, ingredients: [{ name: 'Spinach', grams: 50 }] },
};
const lines = (days: ShoppingMeal[][]) => mergeShoppingLines(planShoppingLines(days, recipes, {}));
const line = (days: ShoppingMeal[][], name: string) => lines(days).find((l) => l.name === name)!;

describe('recipeEntryMeals', () => {
  it('turns each added recipe into its current version at the saved servings', () => {
    expect(recipeEntryMeals([{ recipeId: 'r1', servings: 6 }], book)).toEqual([
      { kind: 'recipe', name: 'Breakfast Sandwich', versionId: 'v1', servings: 6, entryRecipeId: 'r1' },
    ]);
  });

  it('scales the ingredients to those servings and says so under the line', () => {
    const spinach = line([recipeEntryMeals([{ recipeId: 'r1', servings: 6 }], book)], 'Spinach');
    expect(spinach.qty).toBe(300);
    expect(spinach.mealCount).toBe(0);
    expect(spinach.added).toEqual([{ recipeId: 'r1', name: 'Breakfast Sandwich', servings: 6 }]);
    expect(shoppingFromText(spinach)).toBe('Breakfast Sandwich · 6 servings');
  });

  it('adds on top of the same recipe in the plan, and the sub-line shows both', () => {
    const plan: ShoppingMeal[] = [{ kind: 'recipe', name: 'Breakfast Sandwich', versionId: 'v1', servings: 1 }];
    const spinach = line([plan, plan, recipeEntryMeals([{ recipeId: 'r1', servings: 6 }], book)], 'Spinach');
    expect(spinach.qty).toBe(400);
    expect(spinach.mealCount).toBe(2);
    expect(shoppingFromText(spinach)).toBe('Breakfast Sandwich · 2 meals + 6 servings');
  });

  it('sums two added recipes that share an ingredient, and keeps each removable', () => {
    const spinach = line([recipeEntryMeals([{ recipeId: 'r1', servings: 2 }, { recipeId: 'r2', servings: 1 }], book)], 'Spinach');
    expect(spinach.qty).toBe(150);
    expect(spinach.added?.map((a) => a.recipeId)).toEqual(['r1', 'r2']);
    expect(shoppingFromText(spinach)).toBe('Breakfast Sandwich, Green Bowl · 3 servings');
  });

  it('counts a recipe once per line even when it lists an ingredient twice', () => {
    const twice = { v1: { totalGrams: 100, yieldServings: 1, ingredients: [{ name: 'Oats', grams: 40 }, { name: 'Oats', grams: 60 }] } };
    const [oats] = mergeShoppingLines(planShoppingLines([recipeEntryMeals([{ recipeId: 'r1', servings: 2 }], book)], twice, {}));
    expect(oats!.qty).toBe(200);
    expect(oats!.added).toEqual([{ recipeId: 'r1', name: 'Breakfast Sandwich', servings: 2 }]);
  });

  it('writes half servings and a single serving', () => {
    expect(shoppingFromText(line([recipeEntryMeals([{ recipeId: 'r1', servings: 2.5 }], book)], 'Eggs'))).toBe('Breakfast Sandwich · 2½ servings');
    expect(shoppingFromText(line([recipeEntryMeals([{ recipeId: 'r1', servings: 1 }], book)], 'Eggs'))).toBe('Breakfast Sandwich · 1 serving');
  });

  it('keeps a recipe the client can no longer read as a removable line without ingredients', () => {
    const [gone] = lines([recipeEntryMeals([{ recipeId: 'gone', servings: 3 }], book)]);
    expect(gone).toMatchObject({ name: 'Recipe', unit: 'none', unavailable: true, added: [{ recipeId: 'gone', name: 'Recipe', servings: 3 }] });
    expect(shoppingFromText(gone!)).toBe('Ingredients not available');
  });

  it('leaves plan-only lines as they were', () => {
    const [eggs] = lines([[{ kind: 'recipe', name: 'Breakfast Sandwich', versionId: 'v1', servings: 1 }]]);
    expect(eggs).not.toHaveProperty('added');
    expect(shoppingFromText(eggs!)).toBe('Breakfast Sandwich · 1 meal');
  });
});

describe('recipeEntryKeys', () => {
  it('gives the line keys of one added recipe: what to untick, and how many ingredients went on', () => {
    expect(recipeEntryKeys({ recipeId: 'r1', servings: 6 }, book, recipes)).toEqual([shoppingLineKey('Eggs', 'g'), shoppingLineKey('Spinach', 'g')]);
  });

  it('gives none for a recipe without readable ingredients', () => {
    expect(recipeEntryKeys({ recipeId: 'gone', servings: 6 }, book, recipes)).toEqual([]);
  });
});

describe('entryButtonState', () => {
  it('offers Add until the recipe is on the list at the stepper servings', () => {
    expect(entryButtonState(null, 6)).toBe('add');
    expect(entryButtonState(6, 6)).toBe('on_list');
    expect(entryButtonState(2.5, 2.5)).toBe('on_list');
  });

  it('offers Add again once the stepper changes', () => {
    expect(entryButtonState(6, 7)).toBe('add');
  });
});

describe('addedToast', () => {
  it('says how many ingredients for how many servings', () => {
    expect(addedToast(8, 6)).toBe('8 ingredients added for 6 servings');
    expect(addedToast(1, 1)).toBe('1 ingredient added for 1 serving');
    expect(addedToast(3, 2.5)).toBe('3 ingredients added for 2½ servings');
  });
});

describe('openCount', () => {
  const merged = [{ key: 'g:eggs' }, { key: 'g:spinach' }];

  it('counts unticked plan and recipe lines and unticked own items', () => {
    expect(openCount(merged, [
      { source: 'plan', plan_key: 'g:eggs', checked: true },
      { source: 'own', plan_key: null, checked: false },
      { source: 'own', plan_key: null, checked: true },
    ])).toBe(2);
  });

  it('ignores a tick for a line no longer on the list and an unticked tick row', () => {
    expect(openCount(merged, [
      { source: 'plan', plan_key: 'g:oats', checked: true },
      { source: 'plan', plan_key: 'g:eggs', checked: false },
    ])).toBe(2);
    expect(openCount([], [])).toBe(0);
  });
});

describe('recipeListTarget', () => {
  const own = (id: string, created_at: string) => ({ id, kind: 'own', created_at });

  it('uses the week plan list for a client with a plan', () => {
    expect(recipeListTarget(true, [own('a', '2026-12-01')])).toEqual({ kind: 'plan' });
  });

  it('uses the first own list without a plan', () => {
    expect(recipeListTarget(false, [own('b', '2026-12-02'), { id: 'p', kind: 'plan', created_at: '2026-11-01' }, own('a', '2026-12-01')])).toEqual({ kind: 'own', listId: 'a' });
  });

  it('makes "My list" when there is no own list', () => {
    expect(recipeListTarget(false, [{ id: 'p', kind: 'plan', created_at: '2026-11-01' }])).toEqual({ kind: 'new', name: 'My list' });
  });
});

describe('SHOPPING_LIMITS', () => {
  it('matches the recipe limits of the database', () => {
    expect(SHOPPING_LIMITS).toMatchObject({ recipes: 50, minServings: 0.5, maxServings: 100 });
  });
});
