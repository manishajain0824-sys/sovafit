import { COMMUNITY_REPORT_REASONS, parseHoldReasons, type CommunityHoldReason, type CommunityNumbers } from '@caltracker/shared';

/** The review queue for shared barcodes (admin_community_food_queue). It never says who wrote or reported a food. */
export type SharedFoodItem = CommunityNumbers & {
  kind: 'held' | 'hidden';
  id: string;
  barcode: string;
  name: string;
  reasons: string[];
  reports: Record<string, number>;
  since: string;
  /** The food already shared for the same barcode. */
  shared: (CommunityNumbers & { name: string }) | null;
};
export type SharedFoodQueue = { total: number; items: SharedFoodItem[] };

const WHY: Record<CommunityHoldReason, string> = {
  calories_high: 'Over 900 kcal per 100 g',
  macros_over: 'Protein, carbs and fat are over 100 g',
  calories_mismatch: 'Calories do not match protein, carbs and fat',
  barcode: 'The barcode is not a real one',
  name_length: 'The name is too short or too long',
  name_contact: 'The name may have a link or contact details',
  clash: 'Different from the food already shared',
  reported_before: 'This barcode was reported before',
};

/** Why it waits, one line each. */
export function whyWaiting(item: Pick<SharedFoodItem, 'kind' | 'reasons' | 'reports'>): string[] {
  if (item.kind === 'held') return parseHoldReasons(item.reasons).map((r) => WHY[r]);
  return COMMUNITY_REPORT_REASONS.filter((r) => (item.reports[r.key] ?? 0) > 0).map((r) => `${r.label} (${item.reports[r.key]})`);
}

/** The database refuses these as they are; a real fix or a delete is left. */
export const canApprove = (reasons: readonly string[]): boolean => !reasons.some((r) => ['calories_high', 'macros_over', 'barcode', 'name_length'].includes(r));
/** A barcode that is not a real one cannot be put right here. */
export const canFix = (reasons: readonly string[]): boolean => !reasons.includes('barcode');

const n = (v: number) => String(Math.round(v * 10) / 10);
export const numbersLine = (v: CommunityNumbers): string => `${n(v.kcal)} kcal · protein ${n(v.protein)} g · carbs ${n(v.carbs)} g · fat ${n(v.fat)} g`;

/** The Fix dialog's fields, or the sentence to show. The database checks the values again. */
export function fixFields(form: FormData): { ok: true; food: CommunityNumbers & { name: string } } | { ok: false; error: string } {
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === 'string' ? v.trim() : '';
  };
  const name = text('name');
  if (!name) return { ok: false, error: 'Write the name.' };
  const num = (k: string) => (/^\d{1,4}([.,]\d{1,2})?$/.test(text(k)) ? Number(text(k).replace(',', '.')) : null);
  const [kcal, protein, carbs, fat] = [num('kcal'), num('protein'), num('carbs'), num('fat')];
  if (kcal === null || protein === null || carbs === null || fat === null) return { ok: false, error: 'Write all four numbers, per 100 g.' };
  return { ok: true, food: { name, kcal, protein, carbs, fat } };
}
