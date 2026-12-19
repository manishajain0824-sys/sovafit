import { amountText, defaultAmountFor, parseFoodAmount, type ServingOption } from '@caltracker/shared';

type Logged = { quantity: number; servingLabel: string; grams: number };

/** Serving labels match whatever their case or outer spaces ("1 Cup " is "1 cup"), as the server's own check does. */
export const sameServing = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The serving a food was logged with, as a choice: grams per one of it, read back from the logged item. */
const loggedServing = (i: Logged): ServingOption => ({ label: i.servingLabel, grams: i.quantity > 0 ? Math.round((i.grams / i.quantity) * 100) / 100 : 0 });

/**
 * The servings the amount editor offers for a logged food: the food's own (`servings`, null when it can't be read, as
 * for a recipe), always with the one it was logged with, first when the food no longer lists it.
 */
export function editAmountChoices(i: Logged, servings: readonly ServingOption[] | null): ServingOption[] {
  const own = (servings ?? []).filter((s) => s.grams > 0);
  if (own.some((s) => sameServing(s.label, i.servingLabel))) return [...own];
  return [loggedServing(i), ...own];
}

/** The editor opens on the logged serving and amount. */
export function editAmountStart(i: Logged): { servingLabel: string; quantityText: string } {
  return { servingLabel: i.servingLabel, quantityText: amountText(i.quantity) };
}

/**
 * The amount shown after picking another serving: the logged amount when it is the serving the food was logged with,
 * otherwise that serving's own sensible start (100 for grams, 1 for a cup or a piece), as on the add screen. So
 * 1.5 cups switched to g reads 100 g, never 1.5 g.
 */
export function editAmountForServing(i: Logged, servingLabel: string): string {
  return amountText(sameServing(servingLabel, i.servingLabel) ? i.quantity : defaultAmountFor(servingLabel));
}

/** What Save sends (update_meal_item), or null when the typed amount isn't usable or nothing changed. */
export function editAmountSave(i: Logged, serving: ServingOption, quantityText: string): { quantity: number; servingLabel: string } | null {
  const quantity = parseFoodAmount(quantityText, serving.grams);
  if (quantity === null || quantity <= 0) return null;
  if (quantity === i.quantity && sameServing(serving.label, i.servingLabel)) return null;
  return { quantity, servingLabel: serving.label };
}
