// "More nutrients" on the Food screen (MJ, 24 Dec): the five label numbers added up over a meal's foods and a day's meals.
// A number nobody typed is unknown, never 0, and a sum that misses one says so.
import { LABEL_KEYS, LABEL_UNITS, type LabelFields, type LabelKey } from './food';

export type NutrientSum = {
  /** The known numbers added up, not rounded (nutrientText rounds); null when no part knows it. */
  values: Record<LabelKey, number | null>;
  /** True when a number is there but at least one part does not know its share: the real total can be higher. */
  partial: Record<LabelKey, boolean>;
};

const each = <T,>(of: (k: LabelKey) => T): Record<LabelKey, T> => ({ sugar: of('sugar'), addedSugar: of('addedSugar'), fiber: of('fiber'), satFat: of('satFat'), sodium: of('sodium') });

/** One food, or one meal typed by hand: a missing number is unknown. */
export const nutrientsOf = (label: LabelFields | null | undefined): NutrientSum => ({ values: each((k) => label?.[k] ?? null), partial: each(() => false) });

/** A meal from its foods, or a day from its meals. Leave empty meals out: they would count as unknown. */
export function sumNutrients(parts: readonly NutrientSum[]): NutrientSum {
  const values = each((k) => {
    const known = parts.flatMap((p) => p.values[k] ?? []);
    return known.length === 0 ? null : known.reduce((a, b) => a + b, 0);
  });
  const partial = each((k) => values[k] !== null && parts.some((p) => p.values[k] === null || p.partial[k]));
  // Added sugars are part of total sugars: more added than total means a wrong number, but only when both sums are complete.
  // A partial total can be lower than the known added sugars, and both stay true. The 0.05 is for adding tenths.
  if (values.addedSugar !== null && values.sugar !== null && !partial.addedSugar && !partial.sugar && values.addedSugar > values.sugar + 0.05) values.addedSugar = null;
  return { values, partial };
}

/** False when nothing is known: the line is not shown at all. */
export const hasNutrients = (s: NutrientSum): boolean => LABEL_KEYS.some((k) => s.values[k] !== null);

/** The line under the numbers; null when every number shown is complete. */
export const partialNote = (s: NutrientSum, of: 'foods' | 'meals'): string | null =>
  LABEL_KEYS.some((k) => s.partial[k]) ? `Some ${of} don’t have every number, so the real total can be higher.` : null;

/** "24.3 g", "1,240 mg", "0 g" for a known zero, "—" when nobody knows it. */
export function nutrientText(key: LabelKey, value: number | null): string {
  if (value === null) return '—';
  const n = key === 'sodium' ? Math.round(value) : Math.round(value * 10) / 10;
  return `${n.toLocaleString('en-US')} ${LABEL_UNITS[key]}`;
}

/** The numbers every part knows, to log the same again as typed numbers: a partial sum would look complete there, so it is left out. */
export function completeLabel(s: NutrientSum): LabelFields | undefined {
  const known = LABEL_KEYS.filter((k) => s.values[k] !== null && !s.partial[k]);
  if (known.length === 0) return undefined;
  // One decimal, as saved; the database refuses more added than total sugars, which rounding could cause.
  const label: LabelFields = Object.fromEntries(known.map((k) => [k, Math.round((s.values[k] ?? 0) * 10) / 10]));
  if (label.addedSugar !== undefined && label.sugar !== undefined && label.addedSugar > label.sugar) delete label.addedSugar;
  return label;
}
