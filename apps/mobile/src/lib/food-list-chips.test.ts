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

  it('shows an empty state per list', () => {
    expect(src).toContain('food-empty-${list}');
  });

  it('its rows are the main page rows: the same heart, small +, swipe and Undo bar, no copies', () => {
    const main = readFileSync(join(__dirname, '..', 'app/(app)/food/add.tsx'), 'utf8');
    for (const part of ['<FoodHeartButton', '<FoodSmallPlusButton', '<SwipeRemoveRow', 'removeAction(', '<UndoToast', 'useSwipeRemoveHost()', 'useRemovedRows(', 'useFoodHearts(', 'rowMeta(', 'removedMessage(', 'REMOVE_UNDO_MS', 'insetRight clip']) {
      expect(src, part).toContain(part);
      expect(main, part).toContain(part);
    }
    const style = (from: string, name: string) => new RegExp(`\\n  ${name}: (\\{.*\\}),`).exec(from)?.[1];
    expect(style(src, 'listRow')).toBe(style(main, 'row'));
    expect(style(src, 'rowMain')).toBe(style(main, 'rowMain'));
    expect(style(src, 'numbers')).toBe(style(main, 'numbers'));
  });

  it('the Recent and Favorites rows of Add a meal keep the macros together too (small phone, largest text)', () => {
    const main = readFileSync(join(__dirname, '..', 'app/(app)/food/add.tsx'), 'utf8');
    expect(main).toContain('const meta = rowMeta(recentFoodMeta(f));');
    expect(main).toContain('const amount = rowMeta(favoriteMeta(withPacket));');
    // No food row shows its numbers line without rowMeta.
    expect(main).not.toMatch(/= recentFoodMeta\(/);
    expect(main).not.toMatch(/= favoriteMeta\(/);
  });

  it('Favorites do not swipe, typed matches do not swipe, and picking for a recipe hides only the +', () => {
    expect(src).toMatch(/renderRow\('fav', r, r\.food\.snapshot\.name, rowMeta\([^\n]*r\.amount\)\)\)/);
    expect(src).toContain('searching ? undefined : () => removeRow(kind, r, name)');
    expect(src).toContain('{add && !picking ? <FoodSmallPlusButton');
    // The fourth: "+ Create a food" keeps Create a food while picking, else the one Create form.
    expect(src.match(/picking/g)).toHaveLength(4);
  });

  it("the food page's own heart is waited for by the lists too", () => {
    const detail = readFileSync(join(__dirname, '..', 'app/(app)/food/detail.tsx'), 'utf8');
    expect(detail.match(/listWrites\.track\((remove|save)Favourite\(/g)).toHaveLength(2);
    expect(detail.match(/(remove|save)Favourite\(/g)).toHaveLength(2);
  });

  it('says Favorites, not Favourites', () => {
    expect(src).toContain("searching ? 'Favorite matches' : 'Favorites'");
    expect(readFileSync(join(__dirname, '..', 'app/(app)/food/detail.tsx'), 'utf8')).toContain("'Remove from favorites' : 'Add to favorites'");
  });

  it('the database result rows have the same inset divider as the Recent and Favorites rows', () => {
    expect(src).toMatch(/<FoodGroup insetRight>\s*\{merged\.map/);
  });
});
