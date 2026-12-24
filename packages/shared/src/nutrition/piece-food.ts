// Create a food "1 piece": switching between an amount and a piece, and the words around the numbers.
import { amountText, parseNutrient, parsePerAmount, toPer100, type CustomFoodForm } from './food-client';
import { pieceServingLabel, pieceWord, type FoodMode } from './piece-word';

/**
 * Switches what the numbers are for; the numbers themselves never change. A typed amount in g becomes the weight (the
 * untouched 100 does not), and the weight becomes the amount. With no weight the amount is left empty, to be filled in:
 * 100 g would silently make the food wrong. A drink's ml amount is no weight, so it waits as typed. An older food's
 * serving name stays in the form, so switching back finds it; customFoodPayload uses it only in the mode it belongs to.
 */
export function switchFoodMode(form: CustomFoodForm, mode: FoodMode): CustomFoodForm {
  if (form.mode === mode) return form;
  const servingMode = form.servingMode || form.mode;
  if (mode === 'piece') {
    const per = form.per.trim();
    const typed = form.perUnit === 'g' && per !== '100' ? per : parsePerAmount(form.weight) === 100 && form.perUnit === 'g' ? form.weight : '';
    return { ...form, mode, weight: typed, servingMode };
  }
  if (form.perUnit === 'ml' && form.weight.trim() === '') return { ...form, mode, servingMode };
  return { ...form, mode, per: form.weight.trim(), perUnit: 'g', servingMode };
}

/** What the numbers are for: "1 bar", "100 g", "250 ml". */
export function numbersFor(form: CustomFoodForm): string {
  if (form.mode === 'piece') return `1 ${pieceWord(form)}`;
  return form.per.trim() === '' ? 'the amount above' : `${form.per.trim()} ${form.perUnit}`;
}

export const numbersHeading = (form: CustomFoodForm): string => `For ${numbersFor(form)}`;

/** "1 bar (40 g) = 200 kcal. That is 500 kcal per 100 g.": catches the label's per-100 g column typed for one piece. */
export function pieceCheckLine(form: CustomFoodForm): string | null {
  if (form.mode !== 'piece') return null;
  const [grams, kcal] = [parsePerAmount(form.weight), parseNutrient(form.kcal)];
  if (grams === null || kcal === null) return null;
  return `1 ${pieceServingLabel(pieceWord(form), grams)} = ${amountText(kcal)} kcal. That is ${Math.round(toPer100(kcal, grams))} kcal per 100 g.`;
}
