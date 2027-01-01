// The Filter sheet's sections in order: Quick picks (in the highlighted box), Meal as icon tiles (left out when the meal
// tab fixes it), Diet, Protein source, Dish type. Each tile has an icon key (components/food/recipe-filter-icons.tsx), a
// label and a toggle that returns the new filters. Pure, so it is unit tested; the sheet only draws it.
import {
  FILTER_DIETS,
  FILTER_DISHES,
  FILTER_MEALS,
  FILTER_PROTEINS,
  FILTER_QUICK_PICKS,
  QUICK_PICK_LABELS,
  RECIPE_CATEGORY_LABELS,
  toggleFilterCategory,
  toggleQuickPick,
  type RecipeCategory,
  type RecipeFilters,
} from '@caltracker/shared';

export type FilterTile = { id: string; label: string; iconKey: string; on: (f: RecipeFilters) => boolean; toggle: (f: RecipeFilters) => RecipeFilters };
export type FilterSection = { key: 'meal' | 'quick' | 'diet' | 'protein' | 'dish'; title: string; hint?: string; /** Drawn in the highlighted box. */ boxed?: boolean; tiles: FilterTile[] };

/** Dish type tiles read as plurals in the sheet (the recipe's own tag keeps the shared label). */
const DISH_TILE_LABELS: Partial<Record<RecipeCategory, string>> = { soup: 'Soups', salad: 'Salads', pasta: 'Pastas', bowl: 'Bowls', pizza: 'Pizzas' };

const categoryTile = (c: RecipeCategory, on: (f: RecipeFilters) => boolean): FilterTile => ({
  id: c,
  label: DISH_TILE_LABELS[c] ?? RECIPE_CATEGORY_LABELS[c],
  iconKey: c,
  on,
  toggle: (f) => toggleFilterCategory(f, c),
});

/** The icon-tile sections, top to bottom. (Per serving is drawn by the sheet itself.) */
export const FILTER_SECTIONS: readonly FilterSection[] = [
  {
    key: 'quick',
    title: 'Quick picks',
    boxed: true,
    tiles: FILTER_QUICK_PICKS.map((q) => ({ id: q, label: QUICK_PICK_LABELS[q], iconKey: q, on: (f) => f.quick.includes(q), toggle: (f) => toggleQuickPick(f, q) })),
  },
  { key: 'meal', title: 'Meal', tiles: FILTER_MEALS.map((c) => categoryTile(c, (f) => f.meals.includes(c))) },
  { key: 'diet', title: 'Diet', tiles: FILTER_DIETS.map((c) => categoryTile(c, (f) => f.diets.includes(c))) },
  { key: 'protein', title: 'Protein source', tiles: FILTER_PROTEINS.map((c) => categoryTile(c, (f) => f.proteins.includes(c))) },
  { key: 'dish', title: 'Dish type', tiles: FILTER_DISHES.map((c) => categoryTile(c, (f) => f.dishes.includes(c))) },
];

/** The sections to show: all of them, or without Meal when the meal tab already fixes the meal. */
export const filterSectionsFor = (mealFixed: boolean): readonly FilterSection[] => (mealFixed ? FILTER_SECTIONS.filter((s) => s.key !== 'meal') : FILTER_SECTIONS);

/** Tiles per row: the 5-wide grid of the mockup (a 10-tile section is two rows, the 5 quick picks one). */
export const FILTER_TILES_PER_ROW = 5;

/** Splits a section's tiles into rows of FILTER_TILES_PER_ROW. */
export function tileRows<T>(tiles: readonly T[], perRow: number = FILTER_TILES_PER_ROW): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < tiles.length; i += perRow) rows.push(tiles.slice(i, i + perRow));
  return rows;
}
