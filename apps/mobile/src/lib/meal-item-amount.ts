import { amountText, parseFoodAmount, type ServingOption } from '@caltracker/shared';

type Logged = { quantity: number; servingLabel: string; grams: number };

/** The serving a food was logged with, as a choice: grams per one of it, read back from the logged item. */
const loggedServing = (i: Logged): ServingOption => ({ label: i.servingLabel, grams: i.quantity > 0 ? Math.round((i.grams / i.quantity) * 100) / 100 : 0 });

/**
 * The servings the amount editor offers for a logged food: the food's own (`servings`, null when it can't be read, as
 * for a recipe), always with the one it was logged with, first when the food no longer lists it.
 */
export function editAmountChoices(i: Logged, servings: readonly ServingOption[] | null): ServingOption[] {
  const own = (servings ?? []).filter((s) => s.grams > 0);
  const key = i.servingLabel.trim().toLowerCase();
  if (own.some((s) => s.label.trim().toLowerCase() === key)) return [...own];
  return [loggedServing(i), ...own];
}

/** The editor opens on the logged serving and amount. */
export function editAmountStart(i: Logged): { servingLabel: string; quantityText: string } {
  return { servingLabel: i.servingLabel, quantityText: amountText(i.quantity) };
}

/** What Save sends (update_meal_item), or null when the typed amount isn't usable or nothing changed. */
export function editAmountSave(i: Logged, serving: ServingOption, quantityText: string): { quantity: number; servingLabel: string } | null {
  const quantity = parseFoodAmount(quantityText, serving.grams);
  if (quantity === null || quantity <= 0) return null;
  if (quantity === i.quantity && serving.label === i.servingLabel) return null;
  return { quantity, servingLabel: serving.label };
}
