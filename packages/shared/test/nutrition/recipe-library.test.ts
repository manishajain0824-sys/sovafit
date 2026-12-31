import { describe, expect, it } from 'vitest';
import {
  MAX_SHARE_ITEMS,
  bulkShareClients,
  chosenLabel,
  clientsLosingAccess,
  libraryCountLabel,
  libraryKey,
  libraryList,
  libraryNumbersLine,
  recipeSharedLabel,
  shareRecipesLabel,
  shareRecipesTitle,
  shareRequest,
  shareSheetButtonLabel,
  stopSeeingTitle,
  toggleChosen,
  type LibraryItem,
} from '../../src';

const item = (over: Partial<LibraryItem> & { id: string }): LibraryItem => ({
  kind: 'recipe',
  name: over.id,
  kcal: 400,
  protein: 30,
  audience: 'picked',
  sharedWith: [],
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

const people = [
  { id: 'a', name: 'Alex' },
  { id: 'b', name: 'Sam' },
  { id: 'c', name: 'Priya' },
];

describe('the one recipe list', () => {
  it('puts recipes and meals in one list, newest edit first, then by name', () => {
    const list = libraryList(
      [item({ id: 'old', updatedAt: '2026-12-01T00:00:00Z' }), item({ id: 'b-tie', updatedAt: '2026-12-02T00:00:00Z' })],
      [item({ id: 'new', kind: 'meal', updatedAt: '2026-12-03T00:00:00Z' }), item({ id: 'a-tie', kind: 'meal', updatedAt: '2026-12-02T00:00:00Z' })],
    );
    expect(list.map((i) => i.id)).toEqual(['new', 'a-tie', 'b-tie', 'old']);
  });

  it('keys a recipe and a meal with the same id apart', () => {
    expect(libraryKey({ kind: 'recipe', id: 'x' })).not.toBe(libraryKey({ kind: 'meal', id: 'x' }));
  });

  it('shows only the numbers an item has, never a made-up zero', () => {
    expect(libraryNumbersLine(440, 50)).toBe('440 kcal · 50 g protein');
    expect(libraryNumbersLine(1234.4, 24.36)).toBe('1,234 kcal · 24.4 g protein');
    expect(libraryNumbersLine(440, null)).toBe('440 kcal');
    expect(libraryNumbersLine(null, 20)).toBe('20 g protein');
    expect(libraryNumbersLine(0, null)).toBe('0 kcal');
    expect(libraryNumbersLine(null, null)).toBeNull();
  });

  it('says who has an item in the drawn words', () => {
    expect(recipeSharedLabel(0)).toBe('Not shared');
    expect(recipeSharedLabel(1)).toBe('Shared with 1');
    expect(recipeSharedLabel(3)).toBe('Shared with 3');
    expect(recipeSharedLabel(0, 'all')).toBe('All clients');
    expect(recipeSharedLabel(3, 'all')).toBe('All clients');
  });

  it('counts the list and the choice', () => {
    expect([libraryCountLabel(1), libraryCountLabel(5)]).toEqual(['1 recipe', '5 recipes']);
    expect(chosenLabel(3)).toBe('3 chosen');
    expect([shareRecipesLabel(0), shareRecipesLabel(1), shareRecipesLabel(3)]).toEqual(['Share recipes', 'Share 1 recipe', 'Share 3 recipes']);
    expect(shareRecipesTitle(3)).toBe('Share 3 recipes with');
    expect(shareRecipesTitle(1)).toBe('Share 1 recipe with');
  });

  it('ticks and unticks, up to the most one call can share', () => {
    const one = toggleChosen(new Set(), 'recipe:a');
    expect([...one]).toEqual(['recipe:a']);
    expect([...toggleChosen(one, 'recipe:a')]).toEqual([]);
    const full = new Set(Array.from({ length: MAX_SHARE_ITEMS }, (_, i) => `recipe:${i}`));
    expect(toggleChosen(full, 'recipe:more').size).toBe(MAX_SHARE_ITEMS);
    expect(toggleChosen(full, 'recipe:0').size).toBe(MAX_SHARE_ITEMS - 1);
  });
});

describe('the share sheet', () => {
  it('locks only a client who already has every chosen item', () => {
    const items = [item({ id: '1', sharedWith: ['a', 'b'] }), item({ id: '2', kind: 'meal', sharedWith: ['a'] }), item({ id: '3', audience: 'all' })];
    expect(bulkShareClients(people, items)).toEqual([
      { id: 'a', name: 'Alex', hasIt: true },
      { id: 'b', name: 'Sam', hasIt: false },
      { id: 'c', name: 'Priya', hasIt: false },
    ]);
  });

  it('locks everyone when every chosen item is already for all clients, and nobody when nothing is chosen', () => {
    expect(bulkShareClients(people, [item({ id: '1', audience: 'all' })]).every((c) => c.hasIt)).toBe(true);
    expect(bulkShareClients(people, []).some((c) => c.hasIt)).toBe(false);
  });

  it('names the button after what it will do', () => {
    expect(shareSheetButtonLabel(false, 0)).toBe('Share');
    expect(shareSheetButtonLabel(false, 2)).toBe('Share with 2 clients');
    expect(shareSheetButtonLabel(true, 0)).toBe('Share with all clients');
    expect(shareSheetButtonLabel(true, 2)).toBe('Share with all clients');
  });

  it('asks only to add: recipes and meals apart, and no client list when all clients are ticked', () => {
    const items = [item({ id: 'r' }), item({ id: 'm', kind: 'meal' })];
    const clients = bulkShareClients(people, items);
    expect(shareRequest(items, clients, new Set(['a', 'c', 'gone']), false)).toEqual({ recipeIds: ['r'], mealIds: ['m'], clientIds: ['a', 'c'], all: false });
    expect(shareRequest(items, clients, new Set(['a']), true)).toEqual({ recipeIds: ['r'], mealIds: ['m'], clientIds: [], all: true });
  });

  it('counts who stops seeing an item when All clients is turned off: not the ones with their own share, not the ones picked', () => {
    expect(clientsLosingAccess(people, [], new Set())).toBe(3);
    expect(clientsLosingAccess(people, ['a', 'former'], new Set(['b']))).toBe(1);
    expect(clientsLosingAccess(people, ['a', 'b', 'c'], new Set())).toBe(0);
    expect(stopSeeingTitle(12, 'Turkey Tacos')).toBe('12 clients will stop seeing Turkey Tacos');
    expect(stopSeeingTitle(1, 'Turkey Tacos')).toBe('1 client will stop seeing Turkey Tacos');
  });
});
