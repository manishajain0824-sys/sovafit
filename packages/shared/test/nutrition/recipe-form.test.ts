import { describe, expect, it } from 'vitest';
import { emptyNutrients, recipeTotals, type FoodSnapshot } from '../../src/nutrition/food-nutrients';
import {
  emptyRecipeForm,
  filterShareClients,
  idsToShare,
  ingredientGrams,
  parseCookedWeight,
  parseYield,
  recipeDraftTotals,
  recipeFieldProblems,
  recipeFormProblems,
  recipeMetaLine,
  recipeSharedLabel,
  recipeWholeLine,
  saveRecipeArgs,
  selectAllShown,
  shareButtonLabel,
  togglePicked,
  type RecipeForm,
  type ShareClient,
} from '../../src/nutrition/recipe-form';

const food = (name: string, kcal: number, protein: number): FoodSnapshot => ({
  name,
  brand: null,
  source: 'custom',
  per100g: { ...emptyNutrients(), kcal, protein, carbs: 10, fat: 2 },
  servings: [{ label: '1 cup', grams: 150 }],
});
const rice = food('Rice', 130, 2.7);
const chicken = food('Chicken', 165, 31);

const form = (over: Partial<RecipeForm> = {}): RecipeForm => ({
  ...emptyRecipeForm(),
  name: 'Chicken rice bowl',
  yieldServings: '2',
  ingredients: [
    { foodVersionId: 'v1', snapshot: rice, servingLabel: '100 g', quantity: 2 },
    { foodVersionId: 'v2', snapshot: chicken, servingLabel: 'g', quantity: 300 },
  ],
  ...over,
});

describe('parseYield / parseCookedWeight', () => {
  it('accepts 1 to 100 servings, with a comma or a point, rounded to two decimals', () => {
    expect(parseYield('4')).toBe(4);
    expect(parseYield('2,5')).toBe(2.5);
    expect(parseYield('1.333')).toBe(1.33);
    expect(parseYield('100')).toBe(100);
  });
  it('refuses empty, text, below 1 and above 100', () => {
    for (const t of ['', ' ', 'abc', '0', '0.5', '101', '-2', '1e2']) expect(parseYield(t)).toBeNull();
  });
  it('cooked weight: empty is null, a positive number is kept, junk is invalid', () => {
    expect(parseCookedWeight('')).toBeNull();
    expect(parseCookedWeight('1397')).toBe(1397);
    expect(parseCookedWeight('0')).toBe('invalid');
    expect(parseCookedWeight('x')).toBe('invalid');
  });
});

describe('ingredientGrams', () => {
  it('uses the chosen serving times the amount', () => {
    expect(ingredientGrams({ foodVersionId: 'v', snapshot: rice, servingLabel: '1 cup', quantity: 2 })).toBe(300);
    expect(ingredientGrams({ foodVersionId: 'v', snapshot: rice, servingLabel: 'g', quantity: 40 })).toBe(40);
  });
  it('is 0 for a serving the food does not list', () => {
    expect(ingredientGrams({ foodVersionId: 'v', snapshot: rice, servingLabel: 'bucket', quantity: 1 })).toBe(0);
  });
});

describe('recipeFormProblems', () => {
  it('a good form has none', () => expect(recipeFormProblems(form())).toEqual([]));
  it('asks for a name, servings and an ingredient, in form order', () => {
    expect(recipeFormProblems({ ...emptyRecipeForm(), yieldServings: '' })).toEqual([
      'Give the recipe a name.',
      'Servings it makes: a number from 1 to 100.',
      'Add at least one ingredient.',
    ]);
  });
  it('limits the name to 40, how-to to 4000 and ingredients to 60', () => {
    expect(recipeFormProblems(form({ name: 'x'.repeat(41) }))[0]).toMatch(/up to 40/);
    expect(recipeFormProblems(form({ howTo: 'x'.repeat(4001) }))[0]).toMatch(/up to 4000/);
    const many = Array.from({ length: 61 }, (_, i) => ({ foodVersionId: `v${i}`, snapshot: rice, servingLabel: 'g', quantity: 1 }));
    expect(recipeFormProblems(form({ ingredients: many }))[0]).toMatch(/up to 60/);
  });
  it('flags an ingredient with no amount', () => {
    const bad = form({ ingredients: [{ foodVersionId: 'v1', snapshot: rice, servingLabel: 'g', quantity: 0 }] });
    expect(recipeFormProblems(bad)).toEqual(['Every ingredient needs an amount.']);
  });
});

describe('recipeFieldProblems (the server check, no nutrients needed)', () => {
  it('accepts slim lines and refuses blank serving labels', () => {
    const ok = { name: 'Soup', yieldServings: '2', cookedWeightG: '', howTo: '', ingredients: [{ foodVersionId: 'v', servingLabel: 'g', quantity: 5 }] };
    expect(recipeFieldProblems(ok)).toEqual([]);
    expect(recipeFieldProblems({ ...ok, ingredients: [{ foodVersionId: 'v', servingLabel: ' ', quantity: 5 }] })).toEqual(['Every ingredient needs an amount.']);
  });
});

describe('recipeDraftTotals', () => {
  it('matches the shared recipeTotals (the server uses the same maths)', () => {
    const f = form({ cookedWeightG: '400' });
    const want = recipeTotals(
      [
        { snapshot: rice, grams: 200 },
        { snapshot: chicken, grams: 300 },
      ],
      2,
      400,
    );
    expect(recipeDraftTotals(f)).toEqual(want);
    expect(want.perServing.kcal).toBe(378);
    expect(want.gramsPerServing).toBe(200);
  });
  it('is null with no ingredient or a bad servings number', () => {
    expect(recipeDraftTotals(form({ ingredients: [] }))).toBeNull();
    expect(recipeDraftTotals(form({ yieldServings: '0' }))).toBeNull();
  });
});

describe('saveRecipeArgs', () => {
  it('builds the save_recipe arguments without nutrients or grams', () => {
    const args = saveRecipeArgs('ws', 'rid', form({ howTo: ' 1. Cook. ', cookedWeightG: '400' }), null);
    expect(args.p_recipe).toEqual({ workspace_id: 'ws', id: 'rid', name: 'Chicken rice bowl', yield_servings: 2, cooked_weight_g: 400, how_to: '1. Cook.', photo: null });
    expect(args.p_ingredients).toEqual([
      { food_version_id: 'v1', serving_label: '100 g', quantity: 2 },
      { food_version_id: 'v2', serving_label: 'g', quantity: 300 },
    ]);
  });
  it('maps the photo to the snake_case shape', () => {
    const args = saveRecipeArgs('ws', 'rid', form(), { path: 'p.webp', thumbPath: 'p-thumb.webp', width: 800, height: 600 });
    expect(args.p_recipe.photo).toEqual({ path: 'p.webp', thumb_path: 'p-thumb.webp', width: 800, height: 600 });
  });
});

describe('share picker', () => {
  const clients: ShareClient[] = [
    { id: 'a', name: 'Ana Silva', hasIt: false },
    { id: 'b', name: 'Ben Okafor', hasIt: true },
    { id: 'c', name: 'Cleo Anand', hasIt: false },
  ];
  it('filters by name, any case', () => {
    expect(filterShareClients(clients, 'AN').map((c) => c.id)).toEqual(['a', 'c']);
    expect(filterShareClients(clients, '  ')).toHaveLength(3);
  });
  it('a client who already has the recipe cannot be picked', () => {
    expect([...togglePicked(new Set(), clients, 'b')]).toEqual([]);
    expect([...togglePicked(new Set(), clients, 'a')]).toEqual(['a']);
    expect([...togglePicked(new Set(['a']), clients, 'a')]).toEqual([]);
    expect([...togglePicked(new Set(), clients, 'nobody')]).toEqual([]);
  });
  it('select all skips locked clients and only adds the shown ones', () => {
    expect([...selectAllShown(new Set(), clients)].sort()).toEqual(['a', 'c']);
    expect([...selectAllShown(new Set(), filterShareClients(clients, 'silva'))]).toEqual(['a']);
  });
  it('never sends a locked or unknown id, and caps at 200', () => {
    expect(idsToShare(new Set(['a', 'b', 'zzz']), clients)).toEqual(['a']);
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, hasIt: false }));
    expect(idsToShare(new Set(many.map((c) => c.id)), many)).toHaveLength(200);
  });
  it('labels the button', () => {
    expect([0, 1, 3].map(shareButtonLabel)).toEqual(['Share', 'Share with 1 client', 'Share with 3 clients']);
  });
});

describe('labels', () => {
  it('list meta, whole recipe and shared count', () => {
    expect(recipeMetaLine({ kcal: 457.2, protein: 44.04 })).toBe('457 kcal · 44 g protein per serving');
    expect(recipeMetaLine({ kcal: 1828, protein: 12.5 })).toBe('1,828 kcal · 12.5 g protein per serving');
    expect(recipeWholeLine({ kcal: 1828, grams: 1397, servings: 4 })).toBe('Whole recipe: 1,828 kcal, 1,397 g, 4 servings');
    expect(recipeWholeLine({ kcal: 300, grams: 250, servings: 1 })).toBe('Whole recipe: 300 kcal, 250 g, 1 serving');
    expect([0, 1, 2].map(recipeSharedLabel)).toEqual(['Not shared yet', 'Shared with 1 client', 'Shared with 2 clients']);
  });
});
