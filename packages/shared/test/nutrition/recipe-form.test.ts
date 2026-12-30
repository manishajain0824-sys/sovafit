import { describe, expect, it } from 'vitest';
import { emptyNutrients, recipeTotals, type FoodSnapshot } from '../../src/nutrition/food-nutrients';
import {
  RECIPE_LIMITS,
  emptyRecipeForm,
  filterShareClients,
  firstRecipeProblem,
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
  parseMinutes,
  recipeTimesLine,
  recipeTotalTimeLine,
  minutesLine,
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
    expect(parseYield('1e1')).toBeNull();
    expect(parseCookedWeight('1,200')).toBe(1200);
    expect(parseYield('1.333')).toBe(1.33);
    expect(parseYield('100')).toBe(100);
  });
  it('refuses empty, text, below 1 and above 100', () => {
    for (const t of ['', ' ', 'abc', '0', '0.5', '101', '-2', '1e2']) expect(parseYield(t)).toBeNull();
  });
  it('number shapes: 1, 1.5, 1. and .5 are numbers; long or malformed text is not', () => {
    expect(parseCookedWeight('1')).toBe(1);
    expect(parseCookedWeight('1.5')).toBe(1.5);
    expect(parseCookedWeight('1.')).toBe(1);
    expect(parseCookedWeight('.5')).toBe(0.5);
    expect(parseCookedWeight(' 1,5')).toBe(1.5);
    for (const t of ['.', '1.2.3', '1' + '0'.repeat(30), '1' + '.'.repeat(5000) + 'x']) expect(parseCookedWeight(t)).toBe('invalid');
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
    expect(args.p_recipe).toEqual({ workspace_id: 'ws', id: 'rid', name: 'Chicken rice bowl', yield_servings: 2, cooked_weight_g: 400, how_to: '1. Cook.', description: null, categories: [], prep_minutes: null, cook_minutes: null, photo: null });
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

describe('saveRecipeArgs: notes and bold', () => {
  it('sends the styles for the trimmed text, counted as the database counts, and trimmed notes', () => {
    const { p_recipe } = saveRecipeArgs('ws', 'rid', form({ howTo: ' 🍳 Fry ', howToMarks: [{ from: 4, to: 7, style: 'b' }], notes: ' Rest it. ' }), null);
    expect(p_recipe).toMatchObject({ how_to: '🍳 Fry', how_to_marks: [{ from: 2, to: 5, style: 'b' }], notes: 'Rest it.' });
  });
  it('no styles and blank notes clear them; left out is not sent, so the server keeps them', () => {
    expect(saveRecipeArgs('ws', 'rid', form({ howToMarks: [], notes: ' ' }), null).p_recipe).toMatchObject({ how_to_marks: [], notes: null });
    const { p_recipe } = saveRecipeArgs('ws', 'rid', form(), null);
    expect('notes' in p_recipe || 'how_to_marks' in p_recipe).toBe(false);
  });
  it('notes can be up to 1000 characters', () => {
    expect(recipeFieldProblems(form({ notes: 'x'.repeat(1001) }))).toEqual(['Notes can be up to 1000 characters.']);
    expect(recipeFieldProblems(form({ notes: 'x'.repeat(1000) }))).toEqual([]);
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

describe('categories and minutes', () => {
  it('parses minutes: empty is null, whole 0 to 1440, else invalid', () => {
    expect(parseMinutes('')).toBeNull();
    expect(parseMinutes(' 25 ')).toBe(25);
    expect(parseMinutes('0')).toBe(0);
    expect(parseMinutes('1440')).toBe(1440);
    expect(parseMinutes('1441')).toBe('invalid');
    expect(parseMinutes('2.5')).toBe('invalid');
    expect(parseMinutes('abc')).toBe('invalid');
  });

  it('flags bad minutes in the field checks', () => {
    expect(recipeFormProblems(form({ prepMinutes: '9999' }))).toContain('Prep time: whole minutes, or leave it empty.');
    expect(recipeFormProblems(form({ cookMinutes: 'x' }))).toContain('Cook time: whole minutes, or leave it empty.');
  });

  it('sends categories and minutes to save_recipe (null when empty)', () => {
    const a = saveRecipeArgs('ws', 'rid', form({ categories: ['vegetarian'], prepMinutes: '10', cookMinutes: '' }), null);
    expect(a.p_recipe).toMatchObject({ categories: ['vegetarian'], prep_minutes: 10, cook_minutes: null });
    expect(saveRecipeArgs('ws', 'rid', form(), null).p_recipe).toMatchObject({ categories: [], prep_minutes: null, cook_minutes: null });
  });

  it('words times as "about N min"', () => {
    expect(minutesLine(5)).toBe('about 5 min');
    expect(minutesLine(90)).toBe('about 1 h 30 min');
    expect(minutesLine(120)).toBe('about 2 h');
    expect(recipeTimesLine(15, 30)).toBe('Prep about 15 min · Cook about 30 min');
    expect(recipeTimesLine(null, 30)).toBe('Cook about 30 min');
    expect(recipeTimesLine(null, null)).toBeNull();
  });
  it('leaves out a time of 0 minutes, like one that is not set', () => {
    expect(recipeTimesLine(15, 0)).toBe('Prep about 15 min');
    expect(recipeTimesLine(0, 30)).toBe('Cook about 30 min');
    expect(recipeTimesLine(0, 0)).toBeNull();
    expect(recipeTimesLine(null, 0)).toBeNull();
  });
});

describe('recipe description', () => {
  it('starts empty and is sent trimmed, blank as null', () => {
    expect(emptyRecipeForm().description).toBe('');
    expect(saveRecipeArgs('ws', 'rid', form({ description: '  Warm and filling.  ' }), null).p_recipe.description).toBe('Warm and filling.');
    expect(saveRecipeArgs('ws', 'rid', form({ description: '   ' }), null).p_recipe.description).toBeNull();
  });
  it('is left out when the caller does not send it, so the saved one stays', () => {
    const rest: Omit<RecipeForm, 'description'> & { description?: string } = form();
    delete rest.description;
    expect('description' in saveRecipeArgs('ws', 'rid', rest, null).p_recipe).toBe(false);
  });
  it('allows up to 500 characters', () => {
    expect(RECIPE_LIMITS.descriptionMax).toBe(500);
    expect(recipeFieldProblems(form({ description: 'x'.repeat(500) }))).toEqual([]);
    expect(recipeFieldProblems(form({ description: 'x'.repeat(501) }))).toContain('The description can be up to 500 characters.');
  });
});

describe('firstRecipeProblem: Save goes to the first step with something missing', () => {
  it('nothing missing', () => expect(firstRecipeProblem(form())).toBeNull());
  it('no name: Details, even when the ingredients are missing too', () => {
    expect(firstRecipeProblem(form({ name: ' ', ingredients: [] }))).toEqual({ step: 1, message: 'Give the recipe a name.' });
  });
  it('no ingredients: Ingredients', () => {
    expect(firstRecipeProblem(form({ ingredients: [] }))).toEqual({ step: 2, message: 'Add at least one ingredient.' });
  });
  it('a too long description is on Details, so it comes before the ingredients', () => {
    expect(firstRecipeProblem(form({ description: 'x'.repeat(501), ingredients: [] }))?.step).toBe(1);
  });
  it('a serving the food no longer lists: Ingredients', () => {
    const f = form();
    expect(firstRecipeProblem({ ...f, ingredients: f.ingredients.map((i) => ({ ...i, servingLabel: 'gone' })) })).toEqual({ step: 2, message: 'Every ingredient needs an amount.' });
  });
  it('too long instructions or notes: Instructions', () => {
    expect(firstRecipeProblem(form({ howTo: 'x'.repeat(4001) }))?.step).toBe(3);
    expect(firstRecipeProblem(form({ notes: 'x'.repeat(1001) }))?.step).toBe(3);
  });
});

describe('the recipe page total time', () => {
  it('adds prep and cook into one short time', () => {
    expect(recipeTotalTimeLine(10, 20)).toBe('30 min');
    expect(recipeTotalTimeLine(null, 25)).toBe('25 min');
    expect(recipeTotalTimeLine(15, null)).toBe('15 min');
  });
  it('counts hours from 60 minutes', () => {
    expect(recipeTotalTimeLine(30, 30)).toBe('1 h');
    expect(recipeTotalTimeLine(30, 60)).toBe('1 h 30 min');
  });
  it('is nothing when no time (or 0) is set', () => {
    expect(recipeTotalTimeLine(null, null)).toBeNull();
    expect(recipeTotalTimeLine(0, 0)).toBeNull();
    expect(recipeTotalTimeLine(0, null)).toBeNull();
  });
});
