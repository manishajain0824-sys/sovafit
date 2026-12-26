// The amount box of a food, by serving: how far + and - move it, what a serving starts at, and the size limit.
import { AMOUNT_MAX, AMOUNT_STEP, parseAmount, servingDisplay, stepAmount } from './food-client';

/** The most food one item can be, in grams (the database refuses more; this stops it on the screen first). */
export const AMOUNT_MAX_GRAMS = 5000;

type Unit = 'weight' | 'ounce' | 'other';

/** "g" / "ml" (and "100 g" style labels count as pieces of a serving, not a weight), "oz", or anything else. */
function unitOf(servingLabel: string): Unit {
  const t = servingDisplay(servingLabel).trim().toLowerCase();
  if (t === 'g' || t === 'gram' || t === 'grams' || t === 'ml') return 'weight';
  if (t === 'oz' || t === 'ounce' || t === 'ounces') return 'ounce';
  return 'other';
}

/**
 * Grams in one of this serving when the label itself says: 1 for g and ml, 28.35 for oz, 0 (unknown) for a cup, a piece or
 * a katori. A meal's saved items keep no grams per serving, so this is what the 5,000 g limit can check on that screen.
 */
export function gramsPerServingOf(servingLabel: string): number {
  const u = unitOf(servingLabel);
  return u === 'weight' ? 1 : u === 'ounce' ? 28.3495 : 0;
}

/** One tap of + or -: 10 for grams and ml, 0.5 for ounces and for a cup, a katori, a piece or any other serving. */
export function amountStepFor(servingLabel: string): number {
  const u = unitOf(servingLabel);
  return u === 'weight' ? 10 : u === 'ounce' ? 0.5 : AMOUNT_STEP;
}

/** The amount a serving starts at when it is chosen: 100 for grams/ml, 1 for everything else (1 cup, 1 oz, 1 piece). */
export function defaultAmountFor(servingLabel: string): number {
  return unitOf(servingLabel) === 'weight' ? 100 : 1;
}

/**
 * One tap of + or - on the amount, stepping by the serving (never above the database limit). A cup, a piece or any other
 * serving goes to the next half (stepAmount); grams, ml and ounces add or take one step and never go below one step.
 */
export function stepAmountFor(quantity: number, direction: 1 | -1, servingLabel: string): number {
  // By the unit, not by the step: ounces also step by 0.5 but keep their own rule.
  if (unitOf(servingLabel) === 'other') return stepAmount(quantity, direction);
  const step = amountStepFor(servingLabel);
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const next = Math.round((q + direction * step) * 100) / 100;
  return Math.min(AMOUNT_MAX, Math.max(step, next));
}

/**
 * What was typed in the amount box, or null when it is not usable: not a number, zero, or more than 5,000 g in total
 * (gramsPerServing is how many grams one of the chosen serving is).
 */
export function parseFoodAmount(text: string, gramsPerServing: number): number | null {
  const n = parseAmount(text);
  if (n === null) return null;
  if (Number.isFinite(gramsPerServing) && gramsPerServing > 0 && n * gramsPerServing > AMOUNT_MAX_GRAMS) return null;
  return n;
}

/** True when one more step up would take the food past AMOUNT_MAX_GRAMS (`grams` is the food's weight at `quantity`). */
export function moreExceedsCap(quantity: number, grams: number, label: string): boolean {
  if (!(quantity > 0)) return false;
  return (grams / quantity) * stepAmountFor(quantity, 1, label) > AMOUNT_MAX_GRAMS;
}

/** The most calories one logged item may hold (the database refuses more); ~1,100 g of oil reaches it though the screen allows 5,000 g. */
export const ITEM_KCAL_MAX = 10000;

/** True when an amount's calories are more than one item can hold. */
export function itemTooLarge(kcal: number): boolean {
  return kcal > ITEM_KCAL_MAX;
}
