import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FOOD_LIST, FOOD_LIST_CHIPS, FOOD_LIST_EMPTY, foodListEmpty, shownFoodLists } from './food-list-chips';

describe('Add food list chips', () => {
  it('offers Recent then My foods, Recent first by default', () => {
    expect(FOOD_LIST_CHIPS.map((c) => c.label)).toEqual(['Recent', 'My foods']);
    expect(DEFAULT_FOOD_LIST).toBe('recent');
  });

  it('shows only the chosen list (Favourites go with Recent) and the chips while nothing is typed', () => {
    expect(shownFoodLists(false, 'recent')).toEqual({ chips: true, favs: true, recent: true, mine: false });
    expect(shownFoodLists(false, 'mine')).toEqual({ chips: true, favs: false, recent: false, mine: true });
  });

  it('keeps every match list and hides the chips while searching, whatever chip was on', () => {
    for (const k of ['recent', 'mine'] as const) expect(shownFoodLists(true, k)).toEqual({ chips: false, favs: true, recent: true, mine: true });
  });

  it('shows the chosen list its own empty state only when that list has nothing', () => {
    expect(foodListEmpty('recent', { favs: 0, recent: 0, mine: 3 })).toBe(true);
    expect(foodListEmpty('recent', { favs: 1, recent: 0, mine: 0 })).toBe(false);
    expect(foodListEmpty('recent', { favs: 0, recent: 2, mine: 0 })).toBe(false);
    expect(foodListEmpty('mine', { favs: 4, recent: 4, mine: 0 })).toBe(true);
    expect(foodListEmpty('mine', { favs: 0, recent: 0, mine: 1 })).toBe(false);
    expect(FOOD_LIST_EMPTY.recent).toMatch(/log/);
    expect(FOOD_LIST_EMPTY.mine).toMatch(/create/i);
  });
});

// The app has no component renderer in unit tests: check the screen's wiring from its source.
describe('Add food screen wiring', () => {
  const src = readFileSync(join(__dirname, '..', 'app/(app)/food/search.tsx'), 'utf8');

  it('renders the chips with the same FoodChip as the main Add food tabs, one testID per chip', () => {
    expect(src).toContain('FOOD_LIST_CHIPS.map(');
    expect(src).toContain('<FoodChip');
    expect(src).toContain('testID={`food-list-${c.key}`}');
  });

  it('gives My foods rows the same quick-add + as Recent rows (no new add path)', () => {
    const mineRow = src.slice(src.indexOf('testID={`food-mine-'));
    const rowEnd = mineRow.indexOf('/>');
    expect(mineRow.slice(0, rowEnd)).toContain("onAdd={!picking && recentQuickAdd(f, '') ? () => void quickAdd(f) : undefined}");
    // The + gets `${testID}-add` from Row, i.e. food-mine-<name>-add.
    expect(src).toContain('testID={`${testID}-add`}');
  });

  it('shows an empty state per list', () => {
    expect(src).toContain('food-empty-${list}');
  });
});
