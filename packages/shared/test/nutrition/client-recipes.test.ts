import { describe, expect, it } from 'vitest';
import { clientShareTime, clientShareTimes, coachTabList, assignedList } from '../../src/nutrition/client-recipes';
import type { RecipeCategory } from '../../src/nutrition/recipe-categories';
import { NO_RECIPE_FILTERS } from '../../src/nutrition/recipe-filters';

const joined = '2026-12-01T00:00:00+00:00';
const toAll = '2026-12-10T00:00:00+00:00';

describe('clientShareTime (when an item became mine, for the "new recipes" line)', () => {
  const picked = { audience: 'picked', sharedAllAt: null };
  const all = { audience: 'all', sharedAllAt: toAll };

  it('a picked item: my own share, or nothing', () => {
    expect(clientShareTime(picked, '2026-12-05T00:00:00+00:00', joined)).toBe('2026-12-05T00:00:00+00:00');
    expect(clientShareTime(picked, null, joined)).toBeNull();
  });

  it('a picked item that was once for all clients goes by my share only', () => {
    expect(clientShareTime({ audience: 'picked', sharedAllAt: toAll }, null, joined)).toBeNull();
  });

  it('shared with all clients after I joined: the time it was set to all', () => {
    expect(clientShareTime(all, null, joined)).toBe(toAll);
  });

  it('I joined after it was set to all: old, so no time (also with a later share row, as a meal plan makes)', () => {
    expect(clientShareTime(all, null, '2026-12-11T00:00:00+00:00')).toBeNull();
    expect(clientShareTime(all, '2026-12-12T00:00:00+00:00', '2026-12-11T00:00:00+00:00')).toBeNull();
  });

  it('I had it before it went to all: my first time stays (not told twice)', () => {
    expect(clientShareTime(all, '2026-12-05T00:00:00+00:00', joined)).toBe('2026-12-05T00:00:00+00:00');
  });

  it('a share row made after it went to all does not make it new again', () => {
    expect(clientShareTime(all, '2026-12-20T00:00:00+00:00', joined)).toBe(toAll);
  });

  it('for all clients with no time (the old Meals) never counts, also with a plan share row', () => {
    const old = { audience: 'all', sharedAllAt: null };
    expect(clientShareTime(old, null, joined)).toBeNull();
    expect(clientShareTime(old, '2026-12-28T00:00:00+00:00', joined)).toBeNull();
  });

  it('an unknown join time counts as joined before', () => {
    expect(clientShareTime(all, null, null)).toBe(toAll);
  });
});

describe('clientShareTimes (a whole table of items)', () => {
  it('keeps only the items that have a time, by id', () => {
    const items = [
      { id: 'mine', audience: 'picked', shared_all_at: null },
      { id: 'everyone', audience: 'all', shared_all_at: toAll },
      { id: 'old-meal', audience: 'all', shared_all_at: null },
      { id: 'not-mine', audience: 'picked', shared_all_at: null },
    ];
    const shares = [{ id: 'mine', at: '2026-12-02T00:00:00Z' }, { id: 'old-meal', at: '2026-12-28T00:00:00Z' }, { id: 'removed', at: '2026-12-28T00:00:00Z' }];
    expect(clientShareTimes(items, shares, joined)).toEqual({ mine: '2026-12-02T00:00:00Z', everyone: toAll });
  });
});

const recipe = (name: string, sharedAt: string | null = null, categories: RecipeCategory[] = []) => ({ id: name, name, sharedAt, categories, prepMinutes: null, cookMinutes: null, perServing: { kcal: 300, protein: 20, carbs: 30, fat: 10, fiber: 5 } });
const meal = (name: string) => ({ id: name, name });
const names = (list: { item: { name: string } }[]) => list.map((e) => e.item.name);

describe('coachTabList ("From your coach": recipes and quick recipes in one list)', () => {
  const recipes = [recipe('Bowl', '2026-12-05T00:00:00Z'), recipe('Apple pie')];
  const meals = [meal('Oats'), meal('Dal')];
  const times = { Oats: '2026-12-09T00:00:00Z' };
  const show = (query = '', filters = NO_RECIPE_FILTERS) => coachTabList(recipes, meals, times, { query, filters });

  it('newest share first, then A to Z', () => {
    expect(names(show())).toEqual(['Oats', 'Bowl', 'Apple pie', 'Dal']);
  });

  it('says which kind each is and when it was shared', () => {
    expect(show()[0]).toMatchObject({ kind: 'meal', sharedAt: '2026-12-09T00:00:00Z' });
    expect(show()[1]).toMatchObject({ kind: 'recipe', sharedAt: '2026-12-05T00:00:00Z' });
  });

  it('search looks at both kinds', () => {
    expect(names(show(' a'))).toEqual(['Oats', 'Apple pie', 'Dal']);
    expect(names(show('dal'))).toEqual(['Dal']);
  });

  it('with a filter on, quick recipes drop out (they have no categories)', () => {
    expect(names(show('', { ...NO_RECIPE_FILTERS, quick: ['high_protein'] }))).not.toContain('Oats');
    expect(show('', { ...NO_RECIPE_FILTERS, diets: ['vegan'] })).toEqual([]);
  });
});

describe('assignedList (Add food, Assigned)', () => {
  it('holds both kinds, A to Z', () => {
    const list = assignedList([meal('Oats'), meal('Apple')], [recipe('Bowl')]);
    expect(names(list)).toEqual(['Apple', 'Bowl', 'Oats']);
    expect(list.map((e) => e.kind)).toEqual(['meal', 'recipe', 'meal']);
  });
});
