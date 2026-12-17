// The ingredient chosen on Add food while building my own recipe, handed back to the recipe screen (route params carry
// only small strings, not a food). Same hand-off idea as food-pick.ts.
import { RECIPE_LIMITS, type RecipeFormIngredient } from '@caltracker/shared';

let pending: RecipeFormIngredient | null = null;

export const setPendingIngredient = (i: RecipeFormIngredient | null): void => {
  pending = i;
};

/** The waiting ingredient, once: reading it clears it. */
export function takePendingIngredient(): RecipeFormIngredient | null {
  const i = pending;
  pending = null;
  return i;
}

/** The list with one more ingredient (the same food at the same serving adds to the amount); unchanged at the cap of 60. */
export function withIngredient(list: readonly RecipeFormIngredient[], add: RecipeFormIngredient): RecipeFormIngredient[] {
  const same = list.findIndex((i) => i.foodVersionId === add.foodVersionId && i.servingLabel === add.servingLabel);
  if (same >= 0) return list.map((i, k) => (k === same ? { ...i, quantity: Math.min(RECIPE_LIMITS.quantityMax, Math.round((i.quantity + add.quantity) * 100) / 100) } : i));
  if (list.length >= RECIPE_LIMITS.ingredientsMax) return [...list];
  return [...list, add];
}
