import { MACRO_KEYS, type LabelFields, type MacroKey } from '../food/food';
import { customFoodPayload, emptyCustomFoodForm, parseNutrient, type CustomFoodForm, type PerUnit } from './food-client';

/**
 * The phone's one Create form ("New meal", approved 1 Jan 2027): "Log once" logs the meal as New meal always did;
 * "Log and save" also keeps it as a food in My foods. A saved food is stricter than a meal (a name and all four
 * numbers), so the form is checked before the "Save to my foods" sheet opens, and the sheet's amount turns the typed
 * numbers into the food's per-100 g values (customFoodPayload does the checks and the conversion).
 */

export const SAVE_NEEDS_NUMBERS = 'To save it, fill in all four numbers. 0 is fine.';
export const SAVE_NEEDS_NAME = 'Give the food a name.';
export const AMOUNT_EMPTY = 'Type how much it was. A guess is fine.';
export const AMOUNT_TOO_SMALL = 'That is too little for these numbers. Check the amount.';

const AMOUNT_MIN = 1;
const AMOUNT_MAX = 5000;

export type SaveFoodCheck = { ok: true } | { ok: false; name: string | null; missing: MacroKey[]; line: string | null };

/**
 * Can "Log and save" open its sheet? Needs a name and all four numbers (0 counts). Otherwise: the name box's message,
 * the empty number boxes (they get the warning edge) and the one line above the buttons.
 */
export function saveFoodCheck(form: { name: string; numbers: Record<MacroKey, string> }): SaveFoodCheck {
  const name = form.name.trim() === '' ? SAVE_NEEDS_NAME : null;
  const missing = MACRO_KEYS.filter((k) => form.numbers[k].trim() === '');
  if (!name && missing.length === 0) return { ok: true };
  return { ok: false, name, missing, line: missing.length > 0 ? SAVE_NEEDS_NUMBERS : null };
}

const labelText = (n: number | undefined): string => (n === undefined ? '' : String(n));

/**
 * The food "Log and save" keeps: the meal's numbers (and any label numbers) were for `amount` g or ml, and are saved
 * per 100 with the amount as its serving, so "the same again" stays right. One message for the sheet when it can't be.
 */
export function mealFoodPayload(
  input: { name: string; macros: Record<MacroKey, number>; label: LabelFields; amount: string; unit: PerUnit },
  workspaceId: string,
): { food: Record<string, unknown> } | { error: string } {
  if (input.amount.trim() === '') return { error: AMOUNT_EMPTY };
  const amount = parseNutrient(input.amount);
  if (amount === null) return { error: 'Type a number, like 150.' };
  if (Math.round(amount * 100) / 100 < AMOUNT_MIN) return { error: AMOUNT_TOO_SMALL };
  if (amount > AMOUNT_MAX) return { error: `That is more than ${AMOUNT_MAX} ${input.unit}. Check the amount.` };
  const { macros, label } = input;
  const form: CustomFoodForm = {
    ...emptyCustomFoodForm(),
    name: input.name,
    kcal: String(macros.calories),
    protein: String(macros.protein),
    carbs: String(macros.carbs),
    fat: String(macros.fat),
    sugar: labelText(label.sugar),
    addedSugar: labelText(label.addedSugar),
    fiber: labelText(label.fiber),
    satFat: labelText(label.satFat),
    sodium: labelText(label.sodium),
    per: String(amount),
    perUnit: input.unit,
  };
  const r = customFoodPayload(form, workspaceId);
  if ('food' in r) return r;
  if (r.fields.name) return { error: r.fields.name };
  // Over a per-100 limit ("That is more than …") or macros heavier than the amount: the amount is what is off.
  const values = Object.values(r.fields);
  if (values.some((v) => v.startsWith('That is more than') || v.startsWith('Together with'))) return { error: AMOUNT_TOO_SMALL };
  return { error: r.errors[0] ?? values[0] ?? AMOUNT_TOO_SMALL };
}
