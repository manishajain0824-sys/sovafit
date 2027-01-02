import { describe, expect, it } from 'vitest';
import { NO_RECIPE_FILTERS } from '@caltracker/shared';
import { feedFilterChips, feedFilterEmpty, memberRecipes, recipeTabs, recipeThumbCategory, saveFooter, sharedListState } from './shared-recipes-logic';
import type { SharedRecipe } from './shared-recipes-api';

const share = (id: string, over: Partial<SharedRecipe> = {}) =>
  ({ id, authorId: 'alex', authorName: 'Alex P.', name: id, categories: [], prepMinutes: null, cookMinutes: null, perServing: { kcal: 520, protein: 42, carbs: 55, fat: 15 }, recipeId: `r-${id}`, postId: `p-${id}`, ...over }) as unknown as SharedRecipe;

describe('the tabs', () => {
  it('are From coach, Mine, Favorites until sharing is on, then Shared first', () => {
    expect(recipeTabs(false).map((t) => t.label)).toEqual(['From coach', 'Mine', 'Favorites']);
    expect(recipeTabs(true).map((t) => [t.key, t.label])).toEqual([['coach', 'Shared'], ['mine', 'Mine'], ['favourites', 'Favorites']]);
  });
});

describe('the feed filters', () => {
  it('swap Wins for Recipes once recipes can be shared', () => {
    expect(feedFilterChips(false, 'From Sam').map((f) => f.label)).toEqual(['All', 'From Sam', 'Wins']);
    expect(feedFilterChips(true, 'From Sam').map((f) => f.label)).toEqual(['All', 'From Sam', 'Recipes']);
  });
  it('say what an empty filter means', () => {
    expect(feedFilterEmpty('recipes')).toBe('No recipes shared yet. To share one, open it in Recipes and tap Share to community.');
    expect(feedFilterEmpty('wins')).toBe('No wins shared yet. Share a workout or a sticker!');
    expect(feedFilterEmpty('coach')).toBe('Nothing here yet.');
  });
});

describe('the small card’s picture without a photo', () => {
  it('is the meat or fish first, then the dish, the meal and the diet', () => {
    expect(recipeThumbCategory(['lunch', 'keto', 'chicken'])).toBe('chicken');
    expect(recipeThumbCategory(['dinner', 'soup'])).toBe('soup');
    expect(recipeThumbCategory(['vegetarian', 'breakfast'])).toBe('breakfast');
    expect(recipeThumbCategory(['vegan'])).toBe('vegan');
    expect(recipeThumbCategory([])).toBeNull();
  });
});

describe('members’ recipes in the Shared list', () => {
  const opts = { me: 'me', query: '', filters: NO_RECIPE_FILTERS, copies: {}, hidden: new Set<string>() };

  it('tags each with who shared it, "You" for mine, and marks the ones I saved', () => {
    const got = memberRecipes([share('a'), share('b', { authorId: 'me' })], { ...opts, copies: { a: 'copy' } });
    expect(got.map((e) => [e.share.id, e.tag.label, e.saved])).toEqual([['a', 'Alex P.', true], ['b', 'You', false]]);
  });

  it('leaves out someone I have just blocked', () => {
    expect(memberRecipes([share('a'), share('b', { authorId: 'sam' })], { ...opts, hidden: new Set(['alex']) }).map((e) => e.share.id)).toEqual(['b']);
  });

  it('leaves out what I reported, by the share or by its post', () => {
    expect(memberRecipes([share('a'), share('b'), share('c')], { ...opts, hidden: new Set(['a', 'p-b']) }).map((e) => e.share.id)).toEqual(['c']);
  });

  it('searches by name and filters like the rest of the list', () => {
    const rows = [share('Lemon Herb Fish'), share('Toast', { perServing: { kcal: 100, protein: 2, carbs: 10, fat: 1 } } as never)];
    expect(memberRecipes(rows, { ...opts, query: 'lemon' }).map((e) => e.share.id)).toEqual(['Lemon Herb Fish']);
    expect(memberRecipes(rows, { ...opts, filters: { ...NO_RECIPE_FILTERS, ranges: { ...NO_RECIPE_FILTERS.ranges, protein: { min: 30, max: null } } } }).map((e) => e.share.id)).toEqual(['Lemon Herb Fish']);
  });
});

describe('what the Shared tab shows besides the cards', () => {
  const base = { coach: 'ready', members: 'ready', count: 0, searching: false } as const;

  it('loads until both reads answer', () => {
    expect(sharedListState({ ...base, members: 'loading' })).toEqual({ loading: true, banner: null, box: null, noMatch: false });
    expect(sharedListState({ ...base, coach: 'loading' }).loading).toBe(true);
  });

  it('says nothing is shared yet, or that nothing matches', () => {
    expect(sharedListState(base).box).toBe('empty');
    expect(sharedListState({ ...base, searching: true })).toMatchObject({ box: null, noMatch: true });
  });

  it('shows the error line, never "nothing shared", when a read failed', () => {
    expect(sharedListState({ ...base, members: 'failed' })).toEqual({ loading: false, banner: 'failed', box: null, noMatch: false });
  });

  it('shows the connection box offline with nothing to list, and only the line when there are cards', () => {
    expect(sharedListState({ ...base, members: 'offline' })).toMatchObject({ banner: 'offline', box: 'offline' });
    expect(sharedListState({ ...base, members: 'offline', count: 2 })).toMatchObject({ banner: 'offline', box: null });
  });
});

describe('the button under another member’s recipe', () => {
  const at = (over: Partial<Parameters<typeof saveFooter>[0]> = {}) => saveFooter({ saved: false, saving: false, offline: false, error: null, ...over });

  it('offers to save my own copy', () => {
    expect(at()).toEqual({ kind: 'save', title: 'Save to my recipes', note: 'Saves your own copy to Mine. You can change it.', error: null, disabled: false });
  });
  it('greys without signal', () => {
    expect(at({ offline: true })).toMatchObject({ note: 'No signal. Saving needs a connection.', disabled: true });
  });
  it('offers to try again after a failure', () => {
    expect(at({ error: 'Couldn’t save the recipe. Please try again.' })).toMatchObject({ title: 'Try again', note: null, error: 'Couldn’t save the recipe. Please try again.' });
  });
  it('opens my copy once saved', () => {
    expect(at({ saved: true, offline: true })).toMatchObject({ kind: 'saved', title: 'Saved to Mine', note: null, disabled: false });
  });
});
