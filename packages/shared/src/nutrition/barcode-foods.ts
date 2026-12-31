// Barcode-miss fallback: a food someone in the workspace created for a barcode Open Food Facts didn't know.
// Stored on the workspace's custom foods (foods.barcode, digits only); RLS decides who sees which row
// (the coach sees the workspace's, a client sees the coach pantry and their own). Pure rules only: no I/O here.
import type { FoodSource } from './food-nutrients';
import { emptyCustomFoodForm, foodFromVersionRow, isValidBarcode, perValueText, type CustomFoodField, type CustomFoodForm, type FoodVersionRow, type LoggableFood, type PerUnit } from './food-client';
import { pieceFromServing } from './piece-word';

export { BARCODE_PATTERN, isValidBarcode } from './food-client';

/** The digits of a scanned code (scanner whitespace trimmed), or null when it can't be a product barcode. */
export function cleanBarcode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.trim();
  return isValidBarcode(digits) ? digits : null;
}

/** A foods row from the workspace barcode lookup, with its current version. */
export type BarcodeFoodRow = {
  id: string;
  owner_id: string | null;
  owner_role: string | null;
  barcode: string | null;
  created_at: string;
  food_versions: FoodVersionRow | null;
};

/** The saved food for a barcode: my own entry first, then the coach pantry, newest first. Null when none is usable. */
export function pickWorkspaceBarcodeFood(rows: readonly BarcodeFoodRow[] | null | undefined, me: string | null): LoggableFood | null {
  const usable = (rows ?? []).filter((r) => r.food_versions !== null && isValidBarcode(r.barcode));
  const rank = (r: BarcodeFoodRow) => (me !== null && r.owner_id === me ? 0 : r.owner_role === 'coach' ? 1 : 2);
  const best = [...usable].sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at))[0];
  if (!best || !best.food_versions) return null;
  return { ...foodFromVersionRow(best.food_versions, 'custom'), ownerId: best.owner_id, barcode: best.barcode };
}

/**
 * Lookup order for a scan: the workspace's own saved foods, then the external lookup (Open Food Facts via food-search), then
 * the foods people shared (`community`). The external lookup runs only on a workspace miss, so a hit costs no external
 * request. A workspace failure is thrown, not hidden behind an external call. Shared foods are also tried when the external
 * lookup fails; without a hit there, that failure is the answer. A failure of the shared foods after an external miss is
 * just "not found". Invalid codes go nowhere.
 */
export function barcodeLookupChain<F>(
  workspace: (code: string) => Promise<F | null>,
  external: (code: string) => Promise<F | null>,
  community?: (code: string) => Promise<F | null>,
) {
  return async (code: string): Promise<F | null> => {
    if (!isValidBarcode(code)) return null;
    const own = await workspace(code);
    if (own !== null) return own;
    const shared = () => (community ? community(code).catch(() => null) : Promise.resolve(null));
    try {
      const known = await external(code);
      if (known !== null) return known;
    } catch (e) {
      const found = await shared();
      if (found !== null) return found;
      throw e;
    }
    return shared();
  };
}

type OwnedFood = { source: FoodSource; foodId: string | null; ownerId?: string | null };

/** Only the person who made a custom food edits or deletes it from the app. */
export const canEditCustomFood = (food: OwnedFood, me: string | null): boolean =>
  food.source === 'custom' && food.foodId !== null && me !== null && food.ownerId === me;

/** The list label for a food I created; null for everything else. */
export const customFoodLabel = (food: OwnedFood, me: string | null): string | null => (canEditCustomFood(food, me) ? 'Created by you' : null);

const text = (n: number) => String(Math.round(n * 100) / 100);

/** A saved custom food back in the Create a food form (numbers per its serving, else per 100 g), for editing. Unknown values stay blank. */
export function customFoodFormFrom(food: LoggableFood): CustomFoodForm {
  const p = food.snapshot.per100g;
  const unknown = new Set<string>(p.unknown ?? []);
  // The form shows values per its first serving (what the amount box made), else per 100 g.
  const serving = food.snapshot.servings[0];
  const per = serving && serving.grams >= 1 ? serving.grams : 100;
  const made = serving ? MADE_SERVING.exec(serving.label.trim()) : null;
  const perUnit: PerUnit = made?.[2] === 'ml' ? 'ml' : 'g';
  // An older food's own name ("1 bar") is kept; the old plain "1 serving" and a made label are rebuilt on save.
  const kept = serving && !made && serving.label.trim().toLowerCase() !== '1 serving' ? serving.label.trim() : '';
  // A named serving in g reopens as "1 piece", with its word and weight.
  const piece = serving && kept && serving.grams >= 1 ? pieceFromServing(serving) : null;
  // The fewest decimals that save back to the same stored number (no 110 -> 110.01 drift from the server's rounding).
  const v = (n: number, key: CustomFoodField) => perValueText(n, per, key);
  const opt = (k: 'fiber' | 'sugar' | 'satFat' | 'sodium') => (unknown.has(k) ? '' : v(p[k], k));
  return {
    ...emptyCustomFoodForm(),
    name: food.snapshot.name,
    brand: food.snapshot.brand ?? '',
    kcal: v(p.kcal, 'kcal'),
    protein: v(p.protein, 'protein'),
    carbs: v(p.carbs, 'carbs'),
    fat: v(p.fat, 'fat'),
    fiber: opt('fiber'),
    sugar: opt('sugar'),
    addedSugar: typeof p.micros.addedSugar === 'number' ? v(p.micros.addedSugar, 'addedSugar') : '',
    satFat: opt('satFat'),
    sodium: opt('sodium'),
    per: text(per),
    perUnit,
    servingLabel: kept,
    servingFor: kept ? text(per) : '',
    ...(piece ? { mode: 'piece' as const, ...piece, weight: text(per) } : {}),
  };
}

/** A serving label the amount box made (servingLabelFor): "1 serving (40 g)", "1 serving (250 ml)". */
const MADE_SERVING = /^1 serving \((\d+(?:\.\d+)?) (g|ml)\)$/;
