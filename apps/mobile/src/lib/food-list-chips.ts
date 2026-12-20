/** The two chips under the Add food search box while nothing is typed (MJ, 19 Dec): only the chosen list shows. */
export type FoodListKey = 'recent' | 'mine';

export const FOOD_LIST_CHIPS: readonly { key: FoodListKey; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'mine', label: 'My foods' },
];

export const DEFAULT_FOOD_LIST: FoodListKey = 'recent';

/**
 * Which parts show. Typing hides the chips and keeps every match list, as before. Favourites go with Recent: a
 * favourite is left out of Recent, so it would vanish otherwise.
 */
export function shownFoodLists(searching: boolean, list: FoodListKey): { chips: boolean; favs: boolean; recent: boolean; mine: boolean } {
  if (searching) return { chips: false, favs: true, recent: true, mine: true };
  return { chips: true, favs: list === 'recent', recent: list === 'recent', mine: list === 'mine' };
}

/** The chosen list's empty state shows when that list (with Favourites for Recent) has no foods. */
export function foodListEmpty(list: FoodListKey, counts: { favs: number; recent: number; mine: number }): boolean {
  return list === 'recent' ? counts.favs + counts.recent === 0 : counts.mine === 0;
}

export const FOOD_LIST_EMPTY: Record<FoodListKey, string> = {
  recent: 'Search for a food above, or create your own. Foods you log show up here.',
  mine: 'Foods you or your coach create show up here. Tap "+ Create a food" to make one.',
};
