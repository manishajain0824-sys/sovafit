/** Preparing more servings of a recipe at once, pure (no storage, no UI): the scaled ingredient amounts. */

export const COOK_SERVINGS = { min: 1, max: 100 } as const;

const positive = (n: number | null): n is number => n !== null && Number.isFinite(n) && n > 0;

/** An ingredient's grams when cooking `cook` servings of a recipe that makes `makes`. Not rounded; null when a number is not usable. */
export function scaleGrams(grams: number, cook: number, makes: number): number | null {
  if (!positive(grams) || !positive(cook) || !positive(makes)) return null;
  return cook === makes ? grams : (grams * cook) / makes;
}

/** "240 g"; a trace is "under 1 g", never "0 g". Empty when there is no amount. */
export function cookAmountText(grams: number | null): string {
  if (!positive(grams)) return '';
  return grams < 0.5 ? 'under 1 g' : `${Math.round(grams)} g`;
}

/** Servings to prepare when the recipe opens: what it makes, so the amounts are the saved ones. */
export const startCook = (makes: number): number => makes;

/** The next whole number of servings up or down, 1 to 100 (2.5 goes to 3 or 2). */
export function stepCook(n: number, direction: 1 | -1): number {
  const next = direction === 1 ? Math.floor(n) + 1 : Math.ceil(n) - 1;
  return Math.min(COOK_SERVINGS.max, Math.max(COOK_SERVINGS.min, next));
}
