import type { RecipeForm } from '@caltracker/shared';

/** Everything Save would send, so opening a recipe, or putting a change back, does not count as a change. */
const saved = (f: RecipeForm): string =>
  JSON.stringify([
    f.name,
    f.description,
    f.yieldServings,
    f.prepMinutes,
    f.cookMinutes,
    [...f.categories].sort(),
    f.ingredients.map((i) => [i.foodVersionId, i.servingLabel, i.quantity]),
    f.howTo,
    f.howToMarks ?? [],
    f.notes ?? '',
  ]);

/** Has anything in the Recipe Editor been typed or picked since it was opened? (The photo is asked separately.) */
export function recipeChanged(start: RecipeForm, now: RecipeForm): boolean {
  return start !== now && saved(start) !== saved(now);
}
