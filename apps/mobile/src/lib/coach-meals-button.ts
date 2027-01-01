// The Coach screen's "Recipes from <coach> · N" button (renamed from "Meals from", build 13) (docs/superpowers/specs/2026-11-09-food-and-coach-meals-design.md,
// decision 11). Pure, so it is unit tested.
import { recipesTitle } from './coach-recipes-logic';

/** Its label, count badge and spoken label (recipes and Meals together); null (hidden) when the coach shares none. */
export function coachMealsButton(count: number, firstName: string | null): { label: string; badge: string; accessibilityLabel: string } | null {
  if (count <= 0) return null;
  const label = recipesTitle(firstName);
  return {
    label,
    badge: count > 99 ? '99+' : String(count),
    accessibilityLabel: `${label}, ${count === 1 ? '1 recipe' : `${count} recipes`}`,
  };
}
