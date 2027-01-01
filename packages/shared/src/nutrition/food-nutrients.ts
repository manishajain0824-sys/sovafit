/**
 * N2 food maths (plan: sovafit-ops/plans/nutrition/n2-plan.md). Pure functions, no storage, no UI.
 * Grams are canonical: every food stores nutrients per 100 g and a list of serving options ({label, grams}).
 * The SQL port used by save_recipe / add_meal_items must match these results (rounding included).
 */

import { KG_PER_LB } from '../units/units';
import { mealTypeForMinutes } from '../food/meal-type';

export const GRAMS_PER_OZ = 28.349523125;
export const GRAMS_PER_LB = KG_PER_LB * 1000;

export type FoodSource = 'usda' | 'off' | 'custom' | 'recipe' | 'ref';
export const FOOD_SOURCES: readonly FoodSource[] = ['usda', 'off', 'custom', 'recipe', 'ref'];

/** The five numbers every logged item keeps (kcal, protein, carbs, fat, fiber). */
export type CoreNutrients = { kcal: number; protein: number; carbs: number; fat: number; fiber: number };
export const CORE_KEYS: readonly (keyof CoreNutrients)[] = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];

/** Per 100 g (or per serving for a recipe total). `micros` holds the curated extra keys, numbers only. */
export type Nutrients = CoreNutrients & {
  sugar: number;
  satFat: number;
  /** mg */
  sodium: number;
  micros: Record<string, number>;
  /** Column values nobody entered (they count as 0 in sums, but are shown as a dash). */
  unknown?: ColumnMicro[];
};

export type ColumnMicro = 'fiber' | 'sugar' | 'satFat' | 'sodium';

export type ServingOption = { label: string; grams: number };

/** What a saved copy of a food keeps; never edited, a change makes a new snapshot. */
export type FoodSnapshot = {
  name: string;
  brand: string | null;
  source: FoodSource;
  per100g: Nutrients;
  servings: ServingOption[];
};

export const MAX_SERVING_OPTIONS = 20;
export const MAX_RECIPE_INGREDIENTS = 60;

/** Micronutrients in the order owners look for them (owner feedback 11 Dec): the first four are columns, the rest live in `micros`. */
export const MICRONUTRIENTS = [
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'addedSugar', label: 'Added sugar', unit: 'g' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
  { key: 'potassium', label: 'Potassium', unit: 'mg' },
  { key: 'calcium', label: 'Calcium', unit: 'mg' },
  { key: 'iron', label: 'Iron', unit: 'mg' },
  { key: 'vitaminC', label: 'Vitamin C', unit: 'mg' },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg' },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg' },
] as const;
export type MicronutrientKey = (typeof MICRONUTRIENTS)[number]['key'];

const COLUMN_MICROS: readonly string[] = ['fiber', 'sugar', 'satFat', 'sodium'];

const finite = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);
const round = (n: number, dp: number): number => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

export function emptyNutrients(): Nutrients {
  return { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} };
}

/** One micronutrient value (0 when the food has no data for it). */
export function microValue(n: Nutrients, key: string): number {
  if (COLUMN_MICROS.includes(key)) return n[key as 'fiber' | 'sugar' | 'satFat' | 'sodium'];
  return n.micros[key] ?? 0;
}

/** The micronutrient rows to show, in owner order; rows with no data are left out unless `all`. */
export function microRows(
  n: Nutrients,
  all = false,
): { key: MicronutrientKey; label: string; unit: string; value: number; known: boolean }[] {
  // `known` is false when the source gave no number for it (shown as a dash, not "0 mg").
  return MICRONUTRIENTS.map((m) => ({ ...m, value: microValue(n, m.key), known: COLUMN_MICROS.includes(m.key) ? !n.unknown?.includes(m.key as ColumnMicro) : m.key in n.micros })).filter(
    (r) => all || r.value > 0,
  );
}

/**
 * One serving of a recipe as its micronutrient list shows it: every row, in owner order. A total counts a missing
 * ingredient value as 0, so a 0 nobody is sure of has no number (a dash), while a sum above 0 shows even if part is
 * missing. `unsure` is the version's `unknown_nutrients`; null = an old version that cannot tell.
 */
export function recipeMicroRows(n: Nutrients, unsure: readonly string[] | null): ReturnType<typeof microRows> {
  return microRows(n, true).map((r) =>
    COLUMN_MICROS.includes(r.key) ? { ...r, known: r.value > 0 || (unsure !== null && !unsure.includes(r.key)) } : r,
  );
}

/** A micronutrient for display: mg of 10 or more whole, everything else 1 decimal (no trailing zero); a tiny value shows "<0.1", not "0". */
export function microText(value: number, unit: string): string {
  const v = finite(value);
  const r = unit === 'mg' && v >= 10 ? Math.round(v) : round(v, 1);
  if (v > 0 && r === 0) return `<0.1 ${unit}`;
  return `${r} ${unit}`;
}

/** Nutrients for `grams` of a food that lists them per 100 g. kcal whole, other values to 1 decimal (micros 2). */
export function scaleNutrients(per100g: Nutrients, grams: number): Nutrients {
  const f = finite(grams) / 100;
  const micros: Record<string, number> = {};
  for (const [k, v] of Object.entries(per100g.micros)) micros[k] = round(finite(v) * f, 2);
  return {
    kcal: Math.round(finite(per100g.kcal) * f),
    protein: round(finite(per100g.protein) * f, 1),
    carbs: round(finite(per100g.carbs) * f, 1),
    fat: round(finite(per100g.fat) * f, 1),
    fiber: round(finite(per100g.fiber) * f, 1),
    sugar: round(finite(per100g.sugar) * f, 1),
    satFat: round(finite(per100g.satFat) * f, 1),
    sodium: round(finite(per100g.sodium) * f, 1),
    micros,
    ...(per100g.unknown ? { unknown: per100g.unknown } : {}),
  };
}

/** The core five of a scaled amount: what a logged meal item copies. */
export function coreOf(n: CoreNutrients): CoreNutrients {
  return { kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber };
}

/** Grams for `quantity` of a serving option (fractions such as 0.25 are fine); never negative. */
export function gramsForServing(option: ServingOption, quantity: number): number {
  return round(finite(option.grams) * finite(quantity), 1);
}

/** Nutrients for `quantity` servings of one option of a snapshot. */
export function nutrientsForServings(food: FoodSnapshot, option: ServingOption, quantity: number): Nutrients {
  return scaleNutrients(food.per100g, gramsForServing(option, quantity));
}

export type HouseholdUnit = 'g' | 'kg' | 'oz' | 'lb';
export const HOUSEHOLD_UNITS: readonly HouseholdUnit[] = ['g', 'kg', 'oz', 'lb'];
const GRAMS_PER_UNIT: Record<HouseholdUnit, number> = { g: 1, kg: 1000, oz: GRAMS_PER_OZ, lb: GRAMS_PER_LB };

export function toGrams(amount: number, unit: HouseholdUnit): number {
  return round(finite(amount) * GRAMS_PER_UNIT[unit], 2);
}

export function fromGrams(grams: number, unit: HouseholdUnit): number {
  return round(finite(grams) / GRAMS_PER_UNIT[unit], 2);
}

/** Picker options for a food: its own servings first, then 100 g, g and oz (grams per one unit). Deduplicated by label. */
export function servingChoices(servings: readonly ServingOption[]): ServingOption[] {
  const out: ServingOption[] = [];
  const seen = new Set<string>();
  const add = (o: ServingOption) => {
    const k = o.label.trim().toLowerCase();
    if (!k || seen.has(k) || !(o.grams > 0)) return;
    seen.add(k);
    out.push({ label: o.label.trim(), grams: o.grams });
  };
  servings.slice(0, MAX_SERVING_OPTIONS).forEach(add);
  add({ label: '100 g', grams: 100 });
  add({ label: 'g', grams: 1 });
  add({ label: 'oz', grams: round(GRAMS_PER_OZ, 2) });
  return out;
}

const LABEL_UNIT_GRAMS: Record<string, number> = { g: 1, gram: 1, grams: 1, ml: 1, kg: 1000, oz: GRAMS_PER_OZ, lb: GRAMS_PER_LB };

/**
 * Grams for `quantity` of a serving known only by its label (a plan item or swap that kept no grams): the units
 * servingChoices offers ("g", "100 g", "oz") and a food's own serving with its weight in brackets ("1 serving (40 g)",
 * "Packet (34 g)", "1 cup (240 ml)"; 1 ml counted as 1 g). Null when the label carries no weight ("medium", "serving").
 */
export function servingLabelGrams(label: string | null | undefined, quantity: number | null | undefined): number | null {
  if (quantity == null || !(quantity > 0)) return null;
  // Trim and cap first, so the patterns have no long run to backtrack over.
  const t = (label ?? '').trim().toLowerCase().slice(0, 60);
  const plain = /^(\d+(?:[.,]\d+)?)? ?(g|grams?|ml|kg|oz|lb)$/.exec(t);
  const bracket = plain ? null : /\((\d+(?:[.,]\d+)?) ?(g|ml|kg|oz|lb)\)$/.exec(t);
  const m = plain ?? bracket;
  if (!m) return null;
  const amount = m[1] ? Number(m[1].replace(',', '.')) : 1;
  return round(quantity * amount * LABEL_UNIT_GRAMS[m[2]!]!, 1);
}

/** True when the food came with a serving of its own (a scan or a database hit without one starts on 100 g). */
export function hasOwnServing(servings: readonly ServingOption[]): boolean {
  return servings.some((o) => o.label.trim() !== '' && o.grams > 0);
}

/** The "Packet serving" a person typed in for a food: one chip, `Packet (34 g)`. Null when it is not a usable weight. */
export function packetServing(grams: number | null): ServingOption | null {
  if (grams === null || !Number.isFinite(grams) || grams <= 0 || grams > 5000) return null;
  const g = round(grams, 1);
  return { label: `Packet (${g} g)`, grams: g };
}

/** Parses the typed packet weight ("34", "34.5", "34 g"); null when it is empty or not a weight. */
export function parsePacketGrams(text: string): number | null {
  // Trim first and cap the length, so the pattern has no run of spaces to backtrack over (CodeQL: polynomial regex).
  const t = text.trim();
  if (t.length > 20) return null;
  const m = /^(\d+(?:[.,]\d+)?) ?g?$/i.exec(t);
  if (!m) return null;
  return packetServing(Number(m[1]!.replace(',', '.')))?.grams ?? null;
}
export type RecipeIngredient = { snapshot: FoodSnapshot; grams: number };

export type RecipeTotals = {
  /** everything in the recipe */
  total: Nutrients;
  /** one serving (total / yieldServings) */
  perServing: Nutrients;
  /** ingredient grams, or the cooked weight when given */
  totalGrams: number;
  gramsPerServing: number;
};

function divide(n: Nutrients, by: number): Nutrients {
  const micros: Record<string, number> = {};
  for (const [k, v] of Object.entries(n.micros)) micros[k] = round(v / by, 2);
  return {
    kcal: Math.round(n.kcal / by),
    protein: round(n.protein / by, 1),
    carbs: round(n.carbs / by, 1),
    fat: round(n.fat / by, 1),
    fiber: round(n.fiber / by, 1),
    sugar: round(n.sugar / by, 1),
    satFat: round(n.satFat / by, 1),
    sodium: round(n.sodium / by, 1),
    micros,
  };
}

/**
 * Totals for a recipe. Ingredient amounts are scaled from unrounded sums so rounding never piles up.
 * `cookedWeightG` (optional) replaces the raw ingredient weight for grams per serving, as cooking changes weight.
 * `yieldServings` below 1 (or not a number) counts as 1.
 */
export function recipeTotals(ingredients: readonly RecipeIngredient[], yieldServings: number, cookedWeightG?: number | null): RecipeTotals {
  const sum = emptyNutrients();
  let rawGrams = 0;
  for (const ing of ingredients.slice(0, MAX_RECIPE_INGREDIENTS)) {
    const g = finite(ing.grams);
    const f = g / 100;
    const p = ing.snapshot.per100g;
    sum.kcal += finite(p.kcal) * f;
    sum.protein += finite(p.protein) * f;
    sum.carbs += finite(p.carbs) * f;
    sum.fat += finite(p.fat) * f;
    sum.fiber += finite(p.fiber) * f;
    sum.sugar += finite(p.sugar) * f;
    sum.satFat += finite(p.satFat) * f;
    sum.sodium += finite(p.sodium) * f;
    for (const [k, v] of Object.entries(p.micros)) sum.micros[k] = (sum.micros[k] ?? 0) + finite(v) * f;
    rawGrams += g;
  }
  const servings = yieldServings >= 1 ? yieldServings : 1;
  const totalGrams = round(cookedWeightG && cookedWeightG > 0 ? cookedWeightG : rawGrams, 1);
  const total = divide(sum, 1);
  return { total, perServing: divide(sum, servings), totalGrams, gramsPerServing: round(totalGrams / servings, 1) };
}

/** A recipe as a food: per-100g nutrients of the finished dish plus "1 serving" (and "1 recipe") options. */
export function recipeSnapshot(name: string, ingredients: readonly RecipeIngredient[], yieldServings: number, cookedWeightG?: number | null): FoodSnapshot {
  const t = recipeTotals(ingredients, yieldServings, cookedWeightG);
  const per100g = emptyNutrients();
  if (t.totalGrams > 0) {
    const f = 100 / t.totalGrams;
    // Finer than scaleNutrients (kcal to 0.1) so one serving still matches the per-serving totals.
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium'] as const) per100g[k] = round(t.total[k] * f, 2);
    for (const [k, v] of Object.entries(t.total.micros)) per100g.micros[k] = round(v * f, 3);
  }
  return { name, brand: null, source: 'recipe', per100g, servings: [{ label: '1 serving', grams: t.gramsPerServing }] };
}

/** Grams for a number of servings of a recipe the client chose (halves from the buttons, any typed amount), with the grams of one serving for display. */
export function recipeServingGrams(gramsPerServing: number, servings: number): { gramsPerServing: number; grams: number } {
  return { gramsPerServing: round(finite(gramsPerServing), 1), grams: round(finite(gramsPerServing) * finite(servings), 1) };
}

/**
 * The meal preselected on the "Add to" card when a food is added. It follows the one rule everywhere (mealTypeForMinutes,
 * food/meal-type.ts): Breakfast 04:00-11:00, Lunch 11:00-15:00, Dinner 17:00-22:00, else Snack (owner, 19 Dec: 11:00, not 10:30).
 */
export type DefaultMeal = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack';
export const DEFAULT_MEALS: readonly DefaultMeal[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

export const suggestedMealForMinutes = (minutes: number): DefaultMeal => mealTypeForMinutes(minutes);

export function suggestedMealForDate(date: Date): DefaultMeal {
  return suggestedMealForMinutes(date.getHours() * 60 + date.getMinutes());
}

/** Most recently used first. Items never used go last, keeping their original order (stable). */
export function sortByRecency<T>(items: readonly T[], usedAt: (item: T) => string | number | Date | null | undefined): T[] {
  const t = (item: T): number => {
    const v = usedAt(item);
    if (v === null || v === undefined) return -Infinity;
    const n = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
    return Number.isNaN(n) ? -Infinity : n;
  };
  return items
    .map((item, i) => ({ item, i, t: t(item) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : b.t > a.t ? 1 : -1))
    .map((x) => x.item);
}
