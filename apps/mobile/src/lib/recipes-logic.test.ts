import { describe, expect, it } from 'vitest';
import {
  RECIPE_TABS,
  recipeStarLabel,
  recipesEmptyText,
  baselineSeenAt,
  filterByCategory,
  formFromRecipe,
  isJustShared,
  cookAmountLine,
  ingredientsTitle,
  kcalNumber,
  logLabel,
  makesLine,
  newShareCount,
  newSharesLine,
  recipeFromRows,
  recipesForTab,
  scaledNumbers,
  searchRecipes,
  servingLine,
  stepServings,
  toggleFavourite,
  type RecipeItem,
} from './recipes-logic';

const item = (id: string, extra: Partial<RecipeItem> = {}): RecipeItem => ({
  id,
  name: `Recipe ${id}`,
  ownerRole: 'coach',
  ownerId: 'coach-1',
  versionId: `v-${id}`,
  yieldServings: 4,
  gramsPerServing: 349,
  perServing: { kcal: 457, protein: 43.6, carbs: 52, fat: 9.2, fiber: 5 },
  howTo: '',
  howToMarks: [],
  notes: null,
  description: null,
  cookedWeightG: null,
  categories: [],
  prepMinutes: null,
  cookMinutes: null,
  photo: null,
  updatedAt: '2026-12-10T10:00:00Z',
  sharedAt: null,
  ...extra,
});

describe('recipeFromRows', () => {
  const recipe = {
    id: 'r1',
    name: 'Chicken rice bowl',
    owner_id: 'c1',
    owner_role: 'coach',
    yield_servings: 4,
    how_to: '1. Roast',
    how_to_marks: [{ from: 3, to: 8, style: 'b' }] as unknown,
    notes: 'Keeps 3 days.' as string | null,
    description: 'Sticky roast chicken',
    cooked_weight_g: '1397.5',
    categories: ['vegetarian', 'bogus'],
    prep_minutes: 15,
    cook_minutes: null,
    photo_path: 'ws/r1-p.webp',
    photo_thumb_path: 'ws/r1-p-thumb.webp',
    photo_width: 800,
    photo_height: 600,
    updated_at: '2026-12-10T10:00:00Z',
    current_version_id: 'v1',
    deleted_at: null,
  };
  const version = { id: 'v1', kcal: '457', protein_g: '43.6', carbs_g: '52', fat_g: '9.2', fiber_g: '5', grams_per_serving: '349' };

  it('reads one serving\'s micronutrients, with a dash for a number nobody entered', () => {
    const rows = recipeFromRows(recipe, { ...version, sugar_g: '5.2', sat_fat_g: '0', sodium_mg: '612', micros: { iron: 4.1, note: 'x' }, unknown_nutrients: ['satFat'] }, null)?.microRows;
    const shown = Object.fromEntries((rows ?? []).map((r) => [r.key, r.known ? r.value : null]));
    expect(shown).toMatchObject({ fiber: 5, sugar: 5.2, satFat: null, sodium: 612, iron: 4.1, calcium: null });
    expect(recipeFromRows(recipe, version, null)?.microRows).toBeUndefined();
  });

  it('turns a recipe and its current version into one item (numbers arrive as strings)', () => {
    const r = recipeFromRows(recipe, version, '2026-12-12T09:00:00Z');
    expect(r).toMatchObject({ id: 'r1', versionId: 'v1', gramsPerServing: 349, sharedAt: '2026-12-12T09:00:00Z', ownerRole: 'coach' });
    expect(r?.perServing).toEqual({ kcal: 457, protein: 43.6, carbs: 52, fat: 9.2, fiber: 5 });
    expect(r?.photo).toEqual({ path: 'ws/r1-p.webp', thumbPath: 'ws/r1-p-thumb.webp', width: 800, height: 600 });
  });
  it('carries cooked weight, categories and times', () => {
    const r = recipeFromRows(recipe, version, null);
    expect(r).toMatchObject({ cookedWeightG: 1397.5, categories: ['vegetarian'], prepMinutes: 15, cookMinutes: null });
  });
  it('carries the description (null when the column is blank)', () => {
    expect(recipeFromRows(recipe, version, null)?.description).toBe('Sticky roast chicken');
    expect(recipeFromRows({ ...recipe, description: null }, version, null)?.description).toBeNull();
  });
  it('carries the notes and the bold and italic parts; a style that does not fit the text is left out', () => {
    expect(recipeFromRows(recipe, version, null)).toMatchObject({ notes: 'Keeps 3 days.', howToMarks: [{ from: 3, to: 8, style: 'b' }] });
    expect(recipeFromRows({ ...recipe, notes: null, how_to_marks: [{ from: 3, to: 99, style: 'b' }] }, version, null)).toMatchObject({ notes: null, howToMarks: [] });
  });
  it('drops a recipe with no version, or a deleted one', () => {
    expect(recipeFromRows({ ...recipe, current_version_id: null }, undefined, null)).toBeNull();
    expect(recipeFromRows(recipe, undefined, null)).toBeNull();
    expect(recipeFromRows({ ...recipe, deleted_at: '2026-12-11T00:00:00Z' }, version, null)).toBeNull();
  });
  it('has no photo unless both paths are there', () => {
    expect(recipeFromRows({ ...recipe, photo_thumb_path: null }, version, null)?.photo).toBeNull();
  });
});

describe('recipesForTab', () => {
  const coach = item('a', { sharedAt: '2026-12-12T09:00:00Z' });
  const mine = item('b', { ownerRole: 'client', ownerId: 'me' });
  const all = [item('z', { name: 'Zucchini', ownerRole: 'client', ownerId: 'me' }), coach, mine];
  it('From your coach holds coach recipes only', () => {
    expect(recipesForTab(all, 'coach', new Set(), 'me').map((r) => r.id)).toEqual(['a']);
  });
  it('Mine holds my own recipes, A to Z', () => {
    expect(recipesForTab(all, 'mine', new Set(), 'me').map((r) => r.id)).toEqual(['b', 'z']);
  });
  it('Favourites holds starred ones from either side', () => {
    expect(recipesForTab(all, 'favourites', new Set(['a', 'z']), 'me').map((r) => r.id)).toEqual(['a', 'z']);
  });
  it('a recipe owned by someone else is never in Mine', () => {
    expect(recipesForTab([item('x', { ownerRole: 'client', ownerId: 'other' })], 'mine', new Set(), 'me')).toEqual([]);
  });
});

describe('searchRecipes', () => {
  const list = [item('a', { name: 'Lentil soup' }), item('b', { name: 'Chicken rice bowl' })];
  it('matches any part of the name, ignoring case and spaces at the ends', () => {
    expect(searchRecipes(list, '  RICE ').map((r) => r.id)).toEqual(['b']);
  });
  it('an empty search keeps everything', () => {
    expect(searchRecipes(list, ' ')).toHaveLength(2);
  });
});

describe('new shares', () => {
  it('words one and many', () => {
    expect(newSharesLine(1)).toBe('Your coach shared 1 new recipe.');
    expect(newSharesLine(2)).toBe('Your coach shared 2 new recipes.');
  });
});

describe('what is new since I last looked', () => {
  const times = ['2026-12-14T10:00:00Z', '2026-12-12T09:00:00Z', '2026-12-01T09:00:00Z'];
  it('counts shares after the last look, or all when I never looked', () => {
    expect(newShareCount(times, '2026-12-10T00:00:00Z')).toBe(2);
    expect(newShareCount(times, '2026-12-15T00:00:00Z')).toBe(0);
    expect(newShareCount(times, null)).toBe(3);
    expect(newShareCount([], null)).toBe(0);
  });
  it('marks a coach recipe Just shared only when it came after the last look', () => {
    expect(isJustShared(item('a', { sharedAt: '2026-12-12T09:00:00Z' }), '2026-12-10T00:00:00Z')).toBe(true);
    expect(isJustShared(item('a', { sharedAt: '2026-12-12T09:00:00Z' }), '2026-12-13T00:00:00Z')).toBe(false);
    expect(isJustShared(item('a', { sharedAt: '2026-12-12T09:00:00Z' }), null)).toBe(true);
    expect(isJustShared(item('b'), null)).toBe(false);
  });
});

describe('favourites', () => {
  it('toggles an id without changing the original set', () => {
    const base = new Set(['a']);
    expect([...toggleFavourite(base, 'b')]).toEqual(['a', 'b']);
    expect([...toggleFavourite(base, 'a')]).toEqual([]);
    expect([...base]).toEqual(['a']);
  });
});

describe('servings', () => {
  it('steps by a half; the buttons stop at a half and - never raises a smaller typed amount', () => {
    expect(stepServings(1, 1)).toBe(1.5);
    expect(stepServings(1, -1)).toBe(0.5);
    expect(stepServings(2.25, 1)).toBe(2.5);
    expect(stepServings(2.25, -1)).toBe(2);
    expect(stepServings(0.5, -1)).toBe(0.5);
    expect(stepServings(0.25, -1)).toBe(0.25);
  });
  it('scales the per-serving numbers (kcal whole, grams 1 dp)', () => {
    const s = scaledNumbers(item('a'), 1.5);
    expect(s).toEqual({ kcal: 686, protein: 65.4, carbs: 78, fat: 13.8, grams: 523.5 });
  });
  it('lines read as the mockup', () => {
    expect(servingLine(349)).toBe('1 serving is 349\u00A0g');
    expect(kcalNumber(1197)).toBe('1,197');
    expect(makesLine(4)).toBe('Makes 4 servings');
    expect(makesLine(1)).toBe('Makes 1 serving');
    expect(logLabel(1.5)).toBe('Log 1.5 servings');
    expect(logLabel(1)).toBe('Log 1 serving');
  });
});

describe('formFromRecipe', () => {
  it('keeps cooked weight, categories and times so an edit does not wipe them', () => {
    const f = formFromRecipe(item('a', { name: 'Soup', yieldServings: 2.5, howTo: 'Boil', cookedWeightG: 900, categories: ['vegetarian'], prepMinutes: 10, cookMinutes: 45 }), []);
    expect(formFromRecipe(item('a', { description: 'Slow and cosy' }), []).description).toBe('Slow and cosy');
    expect(f.description).toBe('');
    expect(f).toMatchObject({ name: 'Soup', yieldServings: '2.5', cookedWeightG: '900', howTo: 'Boil', categories: ['vegetarian'], prepMinutes: '10', cookMinutes: '45' });
  });
  it('keeps the notes and the bold and italic parts', () => {
    const marks = [{ from: 0, to: 4, style: 'b' as const }];
    expect(formFromRecipe(item('a', { howTo: 'Boil', howToMarks: marks, notes: 'Freeze it' }), [])).toMatchObject({ howToMarks: marks, notes: 'Freeze it' });
    expect(formFromRecipe(item('a'), [])).toMatchObject({ howToMarks: [], notes: '' });
  });
  it('shows empty text when they were never set', () => {
    expect(formFromRecipe(item('a'), [])).toMatchObject({ cookedWeightG: '', prepMinutes: '', cookMinutes: '' });
  });
});

describe('filterByCategory', () => {
  const list = [item('a', { categories: ['vegetarian'] }), item('b')];
  it('keeps everything with no category, and only matching ones with one', () => {
    expect(filterByCategory(list, null)).toHaveLength(2);
    expect(filterByCategory(list, 'vegetarian').map((r) => r.id)).toEqual(['a']);
  });
});

describe('baselineSeenAt', () => {
  const now = '2026-12-17T10:00:00Z';
  it('on the first look marks existing shares as seen (the newest share time)', () => {
    const times = ['2026-12-01T00:00:00Z', '2026-12-05T00:00:00Z'];
    const base = baselineSeenAt(times, null, now);
    expect(base).toBe('2026-12-05T00:00:00Z');
    expect(newShareCount(times, base)).toBe(0);
    expect(newShareCount([...times, '2026-12-09T00:00:00Z'], base)).toBe(1);
  });
  it('with no shares yet it stores now, so the first share that comes later is new', () => {
    const base = baselineSeenAt([], null, now);
    expect(base).toBe(now);
    expect(newShareCount(['2026-12-18T00:00:00Z'], base)).toBe(1);
  });
  it('does nothing once a time is stored', () => {
    expect(baselineSeenAt(['2026-12-05T00:00:00Z'], '2026-12-02T00:00:00Z', now)).toBeNull();
  });
});

describe('recipesEmptyText (never says "nothing shared" about a list that did not load)', () => {
  it('is hidden on every tab when the load failed or there is no signal', () => {
    for (const tab of ['coach', 'mine', 'favourites'] as const) {
      expect(recipesEmptyText(tab, 'failed', false)).toBeNull();
      expect(recipesEmptyText(tab, 'offline', false)).toBeNull();
      expect(recipesEmptyText(tab, 'failed', true)).toBeNull();
    }
  });
  it('keeps the same words once loaded', () => {
    expect(recipesEmptyText('coach', 'ready', false)).toBe('Your coach has not shared a recipe with you yet.');
    expect(recipesEmptyText('mine', 'ready', false)).toBe('You have not made a recipe yet. Tap New recipe to build one.');
    expect(recipesEmptyText('favourites', 'ready', false)).toBe('Tap the star on a recipe to keep it here.');
    expect(recipesEmptyText('coach', 'ready', true)).toBe('No recipes match that search.');
  });
});

describe('the recipe pages spell "Favorites" like the rest of the app', () => {
  it('the third tab is "Favorites"', () => {
    expect(RECIPE_TABS.map((t) => t.label)).toEqual(['From coach', 'Mine', 'Favorites']);
  });
  it('the star\'s spoken label', () => {
    expect(recipeStarLabel(false)).toBe('Add to favorites');
    expect(recipeStarLabel(true)).toBe('Remove from favorites');
  });
});

describe('servingsBoxWidth (recipe page stepper)', () => {
  it('keeps the number 14 px from each button and never drops under a 44 pt tap target', async () => {
    const { servingsBoxWidth } = await import('./recipes-logic');
    expect(servingsBoxWidth('1')).toBe(44);
    expect(servingsBoxWidth('')).toBe(44);
    expect(servingsBoxWidth('1.5')).toBe(60);
    expect(servingsBoxWidth('12.25')).toBe(86);
    expect(servingsBoxWidth('1.5', 2)).toBe(92);
    expect(servingsBoxWidth('1.5', 0.8)).toBe(60);
  });
});

describe('the recipe name at the largest text (Fable look, 27 Dec 2026)', () => {
  it('measures each word alone: a break is allowed at a space and after a hyphen', async () => {
    const { nameWords } = await import('./recipes-logic');
    expect(nameWords('Sunday vegetable stew')).toEqual(['Sunday', 'vegetable', 'stew']);
    expect(nameWords('  Strawberry-rhubarb   crumble ')).toEqual(['Strawberry-', 'rhubarb', 'crumble']);
    expect(nameWords('')).toEqual([]);
  });
  it('leaves the name alone when its widest word fits the card', async () => {
    const { nameFit } = await import('./recipes-logic');
    expect(nameFit(120, 330)).toBe(1);
    expect(nameFit(329, 330)).toBe(1);
    expect(nameFit(null, 330)).toBe(1);
    expect(nameFit(500, null)).toBe(1);
    expect(nameFit(0, 330)).toBe(1);
    expect(nameFit(500, 0)).toBe(1);
  });
  it('shrinks the name just enough that its widest word stays whole on one line', async () => {
    const { nameFit } = await import('./recipes-logic');
    const fit = nameFit(500, 330);
    expect(fit).toBeLessThan(1);
    expect(500 * fit).toBeLessThanOrEqual(330 - 1);
    expect(500 * fit).toBeGreaterThan(330 - 8);
  });
  it('never shrinks under 0.4 of its size (an absurdly long word then breaks, as before)', async () => {
    const { nameFit, NAME_MIN_FIT } = await import('./recipes-logic');
    expect(NAME_MIN_FIT).toBe(0.4);
    expect(nameFit(5000, 330)).toBe(0.4);
  });
});

describe('Servings to prepare lines', () => {
  it('the heading over the ingredients says how many servings the amounts are for', () => {
    expect(ingredientsTitle(2)).toBe('Ingredients for 2');
    expect(ingredientsTitle(6)).toBe('Ingredients for 6');
    expect(ingredientsTitle(2.5)).toBe('Ingredients for 2.5');
  });
  it('an ingredient shows the saved amount while cooking what the recipe makes, and the scaled amount otherwise', () => {
    expect(cookAmountLine(80, 2, 2)).toEqual({ text: '80 g', changed: false });
    expect(cookAmountLine(80, 6, 2)).toEqual({ text: '240 g', changed: true });
    expect(cookAmountLine(1000, 5, 2)).toEqual({ text: '2,500 g', changed: true });
    expect(cookAmountLine(1, 1, 100)).toEqual({ text: 'under 1 g', changed: true });
    expect(cookAmountLine(1500.4, 2, 2)).toEqual({ text: '1,500 g', changed: false });
  });
  it('a stored amount that is not usable keeps what the page shows today', () => {
    expect(cookAmountLine(0, 6, 2)).toEqual({ text: '0 g', changed: false });
  });
});
