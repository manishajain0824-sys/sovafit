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
  return { values, partial: each((k) => values[k] !== null && parts.some((p) => p.values[k] === null || p.partial[k])) };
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
