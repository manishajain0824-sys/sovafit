// "Recipes from <coach>" (FD1 option A and FD2, PO-approved for build 13): the Food tab card, the list's titles and
// the recipe page's rows. The coach's shared meals are called recipes everywhere the client sees them. Pure, so it is
// unit tested.
import { MACRO_KEYS, formatMacro, type CoachMeal, type MacroKey, type MealMacros } from '@caltracker/shared';

const who = (coachName: string | null) => coachName ?? 'your coach';
const whose = (coachName: string | null) => (coachName ? `${coachName}’s` : 'your coach’s');
const recipes = (n: number) => (n === 1 ? '1 recipe' : `${n} recipes`);

export const recipesTitle = (coachName: string | null) => `Recipes from ${who(coachName)}`;
export const recipesSearchLabel = (coachName: string | null) => `Search ${whose(coachName)} recipes`;
export const recipesCountLine = (n: number) => `${recipes(n)} · tap one to log it`;
export const recipesEmptyText = (coachName: string | null) =>
  coachName ? `${coachName} hasn’t shared any recipes yet.` : 'Your coach hasn’t shared any recipes yet.';

/** How many photo tiles the Food tab card shows. */
export const RECIPE_CARD_TILES = 3;

/** `seeAll` / `seeAllLabel` are null when every recipe already shows as a tile (no list to open; build 13 review). */
export type RecipesCard = { title: string; tiles: CoachMeal[]; seeAll: string | null; seeAllLabel: string | null };

/** The Food tab's card: the newest few recipes and "See all (N)" when there are more than show; null (hidden) when the coach shares none. */
export function recipesCard(meals: readonly CoachMeal[], coachName: string | null): RecipesCard | null {
  if (meals.length === 0) return null;
  const tiles = [...meals].sort((a, b) => (a.updatedAt === b.updatedAt ? 0 : a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, RECIPE_CARD_TILES);
  const more = meals.length > tiles.length;
  return {
    title: recipesTitle(coachName),
    tiles,
    seeAll: more ? `See all (${meals.length})` : null,
    seeAllLabel: more ? `See all ${recipes(meals.length)} from ${who(coachName)}` : null,
  };
}

/** One row per non-blank line of the coach's text. */
export function recipeLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

// "1.", "2)", "3 -", "-", "•", "*" at the start of a step; a bare number followed by a word ("200 ml") is kept.
const STEP_MARK = /^(?:\d+\s*[.)]|\d+\s+-|[-•*])\s*/;

/** One numbered step per line; numbers or bullets the coach typed are dropped (the page numbers them). */
export function recipeSteps(text: string): string[] {
  return recipeLines(text)
    .map((l) => l.replace(STEP_MARK, '').trim())
    .filter((l) => l.length > 0);
}

const UNIT: Record<MacroKey, string> = { calories: 'kcal', protein: 'protein', carbs: 'carbs', fat: 'fat' };

export type MacroTile = { key: MacroKey; value: string; unit: string };

/** The four tiles under the name: "450" kcal, "35 g" protein…; "—" when blank. */
export function recipeMacroTiles(m: MealMacros): MacroTile[] {
  return MACRO_KEYS.map((key) => {
    const v = m[key];
    const value = v === null ? '—' : key === 'calories' ? formatMacro(key, v).replace(/ kcal$/, '') : formatMacro(key, v);
    return { key, value, unit: UNIT[key] };
  });
}
