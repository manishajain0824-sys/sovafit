/**
 * N2 PR 4: the client app's food logic, pure (no storage, no UI): reading what the food-search function and the food
 * tables return, the amount stepper, choosing the meal an item goes to, the custom food form, and plain-words errors.
 * Plan: sovafit-ops/plans/nutrition/n2-plan.md. The numbers themselves come from food-nutrients.ts.
 */
import {
  DEFAULT_MEALS,
  emptyNutrients,
  type DefaultMeal,
  type FoodSnapshot,
  type FoodSource,
  type Nutrients,
  type ServingOption,
} from './food-nutrients';
import { parseDecimal } from '../calculators/input';
import { refAttribution } from '../food/ref-food';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numOr = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};

// ---- Search results -----------------------------------------------------------------------------------------------

/** One line of a USDA search (per 100 g), as the food-search function trims it. */
export type FoodHit = { fdcId: string; name: string; brand: string | null; kcal: number; protein: number; carbs: number; fat: number };

export function parseSearchHits(body: unknown): FoodHit[] {
  if (!isObj(body) || !Array.isArray(body.hits)) return [];
  const out: FoodHit[] = [];
  for (const h of body.hits) {
    if (!isObj(h) || typeof h.name !== 'string' || h.name.trim() === '') continue;
    const id = typeof h.fdc_id === 'number' ? String(h.fdc_id) : typeof h.fdc_id === 'string' ? h.fdc_id : '';
    if (!/^[0-9]{1,12}$/.test(id)) continue;
    out.push({
      fdcId: id,
      name: h.name.trim(),
      brand: typeof h.brand === 'string' && h.brand.trim() !== '' ? h.brand.trim() : null,
      kcal: numOr(h.kcal),
      protein: numOr(h.protein),
      carbs: numOr(h.carbs),
      fat: numOr(h.fat),
    });
  }
  return out;
}

/** A food ready to be logged: the saved version to link the item to, and what to show. */
export type LoggableFood = {
  versionId: string;
  snapshot: FoodSnapshot;
  source: FoodSource;
  attribution: string | null;
  /** The food's own id, for editing/deleting a custom food. Null for USDA / Open Food Facts. */
  foodId: string | null;
  /** From Recents: the serving and amount it was last logged with (the detail screen starts there). */
  last?: { servingLabel: string; quantity: number };
  /** Custom foods from My foods or a barcode scan: who made it (labels "Created by you", gates edit) and its barcode. */
  ownerId?: string | null;
  barcode?: string | null;
};

/** Product barcodes: 8 to 14 ASCII digits (EAN-8, UPC-A, EAN-13, GTIN-14). Same rule as the database check on foods.barcode. */
export const BARCODE_PATTERN = /^[0-9]{8,14}$/;

export const isValidBarcode = (v: unknown): v is string => typeof v === 'string' && BARCODE_PATTERN.test(v);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

function parseServings(v: unknown): ServingOption[] {
  if (!Array.isArray(v)) return [];
  const out: ServingOption[] = [];
  for (const s of v) {
    if (isObj(s) && typeof s.label === 'string' && s.label.trim() !== '' && numOr(s.grams) > 0) out.push({ label: s.label.trim(), grams: numOr(s.grams) });
  }
  return out;
}

function parseNutrients(p: Record<string, unknown>): Nutrients {
  const n = emptyNutrients();
  n.kcal = numOr(p.kcal);
  n.protein = numOr(p.protein);
  n.carbs = numOr(p.carbs);
  n.fat = numOr(p.fat);
  n.fiber = numOr(p.fiber);
  n.sugar = numOr(p.sugar);
  n.satFat = numOr(p.satFat);
  n.sodium = numOr(p.sodium);
  if (isObj(p.micros)) for (const [k, v] of Object.entries(p.micros)) if (typeof v === 'number' && Number.isFinite(v)) n.micros[k] = v;
  return n;
}

/** The function's `{ food }` answer ({ source, version_id, snapshot, attribution? }); null when it is not usable. */
export function parseOpenedFood(body: unknown): LoggableFood | null {
  const f = isObj(body) && isObj(body.food) ? body.food : null;
  if (!f || !isUuid(f.version_id) || !isObj(f.snapshot)) return null;
  const s = f.snapshot;
  if (typeof s.name !== 'string' || s.name.trim() === '' || !isObj(s.per100g)) return null;
  const source: FoodSource = f.source === 'off' ? 'off' : 'usda';
  return {
    versionId: f.version_id,
    source,
    attribution: typeof f.attribution === 'string' ? f.attribution : null,
    foodId: null,
    snapshot: {
      name: s.name.trim(),
      brand: typeof s.brand === 'string' && s.brand.trim() !== '' ? s.brand.trim() : null,
      source,
      per100g: parseNutrients(s.per100g),
      servings: parseServings(s.servings),
    },
  };
}

/** A food_versions row (joined to its food) as a loggable food, for My foods and Recents. */
export type FoodVersionRow = {
  id: string;
  food_id: string;
  name: string;
  brand: string | null;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  fiber_g: number | string | null;
  sugar_g: number | string | null;
  sat_fat_g: number | string | null;
  sodium_mg: number | string | null;
  micros: unknown;
  servings: unknown;
};

export function foodFromVersionRow(
  row: FoodVersionRow,
  kind: 'usda' | 'off' | 'custom' | 'ref',
  last?: { servingLabel: string; quantity: number },
  sourceId?: string | null,
): LoggableFood {
  const per100g: Nutrients = {
    ...emptyNutrients(),
    kcal: numOr(row.kcal),
    protein: numOr(row.protein_g),
    carbs: numOr(row.carbs_g),
    fat: numOr(row.fat_g),
    fiber: numOr(row.fiber_g),
    sugar: numOr(row.sugar_g),
    satFat: numOr(row.sat_fat_g),
    sodium: numOr(row.sodium_mg),
  };
  const blank = ([['fiber', row.fiber_g], ['sugar', row.sugar_g], ['satFat', row.sat_fat_g], ['sodium', row.sodium_mg]] as const)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
  if (blank.length > 0) per100g.unknown = blank;
  if (isObj(row.micros)) for (const [k, v] of Object.entries(row.micros)) if (typeof v === 'number' && Number.isFinite(v)) per100g.micros[k] = v;
  const source: FoodSource = kind;
  return {
    versionId: row.id,
    source,
    attribution: kind === 'off' ? 'Data from Open Food Facts' : kind === 'ref' && sourceId ? refAttribution(sourceId) : null,
    foodId: kind === 'custom' ? row.food_id : null,
    snapshot: { name: row.name, brand: row.brand, source, per100g, servings: parseServings(row.servings) },
    ...(last && last.quantity > 0 && last.servingLabel.trim() !== '' ? { last: { servingLabel: last.servingLabel.trim(), quantity: last.quantity } } : {}),
  };
}

// ---- Amount ------------------------------------------------------------------------------------------------------

export const AMOUNT_STEP = 0.25;
export const AMOUNT_MAX = 10000;

/** One tap of + or - on the amount (0.25 steps, never below 0.25 or above the database limit). */
export function stepAmount(quantity: number, direction: 1 | -1): number {
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const next = Math.round((q + direction * AMOUNT_STEP) / AMOUNT_STEP) * AMOUNT_STEP;
  return Math.min(AMOUNT_MAX, Math.max(AMOUNT_STEP, next));
}

/** What the client typed in the amount box ("1.5", "1,5"); null when it is not a usable amount. */
export function parseAmount(text: string): number | null {
  const n = parseNutrient(text);
  if (n === null || n <= 0 || n > AMOUNT_MAX) return null;
  return Math.round(n * 100) / 100;
}

export const amountText = (q: number): string => String(Math.round(q * 100) / 100);

/**
 * A serving label as people read it. FDC branded foods arrive as "74 GRM (74 g)" (unit codes GRM / MLT): shown as "74 g".
 * Display only: the stored label stays as it is, because the server finds a serving by its label.
 */
export function servingDisplay(label: string): string {
  const t = label
    .trim()
    .replace(/\bGRM\b/gi, 'g')
    .replace(/\bMLT\b/gi, 'ml');
  const m = /^(\d+(?:\.\d+)?)\s*(g|ml)\s*\(\s*(\d+(?:\.\d+)?)\s*(g|ml)\s*\)$/i.exec(t);
  if (m && Number(m[1]) === Number(m[3]) && m[2]!.toLowerCase() === m[4]!.toLowerCase()) return `${m[1]} ${m[2]!.toLowerCase()}`;
  return t;
}

/** The serving and amount the detail screen starts with: the last ones used when that serving still exists, else the first serving x 1. */
export function startingAmount(choices: readonly { label: string }[], last?: { servingLabel: string; quantity: number }): { servingLabel: string | null; quantity: number } {
  const hit = last ? choices.find((c) => c.label.toLowerCase() === last.servingLabel.toLowerCase()) : undefined;
  if (last && hit) return { servingLabel: hit.label, quantity: last.quantity };
  return { servingLabel: null, quantity: 1 };
}

// ---- Which meal an item goes to ------------------------------------------------------------------------------------

/** `empty`: no items, no photo, no name or note and no numbers above 0 (what a half-made meal leaves behind). */
export type MealRef = { id: string; eatenAt: string; hasItems: boolean; empty?: boolean };

/**
 * The meal an added food joins: an existing meal of that type on the day that already holds items (a photo or typed
 * meal would lose its numbers to the item sum, so those are never reused; an empty leftover meal is). `typeOf` names a meal's type from its time.
 */
export function pickTargetMeal<M extends MealRef>(type: DefaultMeal, meals: readonly M[], typeOf: (eatenAt: string) => string): M | null {
  return meals.find((m) => (m.hasItems || m.empty === true) && typeOf(m.eatenAt) === type) ?? null;
}

export const isDefaultMeal = (v: unknown): v is DefaultMeal => typeof v === 'string' && (DEFAULT_MEALS as readonly string[]).includes(v);

// ---- Custom food form ----------------------------------------------------------------------------------------------

export type CustomFoodForm = {
  name: string;
  brand: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  /** "Total sugars" on the label (natural plus added). */
  sugar: string;
  /** "Of which added sugars", kept in `micros.addedSugar`. */
  addedSugar: string;
  satFat: string;
  sodium: string;
  /** Grams in one serving ("1 serving"); blank = no serving, only 100 g / g / oz. */
  servingGrams: string;
  servingLabel: string;
};

export const emptyCustomFoodForm = (): CustomFoodForm => ({
  name: '', brand: '', kcal: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', addedSugar: '', satFat: '', sodium: '', servingGrams: '', servingLabel: '',
});

const NUMBER_FIELDS: { key: keyof CustomFoodForm; label: string; max: number; required: boolean }[] = [
  { key: 'kcal', label: 'Calories', max: 1000, required: true },
  { key: 'protein', label: 'Protein', max: 100, required: true },
  { key: 'carbs', label: 'Carbs', max: 100, required: true },
  { key: 'fat', label: 'Fat', max: 100, required: true },
  { key: 'fiber', label: 'Fiber', max: 100, required: false },
  { key: 'sugar', label: 'Sugar', max: 100, required: false },
  { key: 'satFat', label: 'Saturated fat', max: 100, required: false },
  { key: 'sodium', label: 'Sodium', max: 40000, required: false },
];

/**
 * One strict reader for every number typed in food and recipe forms: digits with one optional decimal point. A comma
 * is read the way it was meant (typedNumberText): "1,200" is 1200 and "12,5" is 12.5. Anything else (letters, "1e3",
 * "0x10", "1,234,5", a minus sign, blanks) is null. Never NaN or Infinity.
 */
export function parseNutrient(text: string): number | null {
  const n = parseDecimal(text);
  return n !== null && Number.isFinite(n) ? n : null;
}

/** Warn (never block) when the calories typed are far from what protein, carbs and fat add up to (4, 4 and 9 kcal per g). */
export function calorieWarning(form: Pick<CustomFoodForm, 'kcal' | 'protein' | 'carbs' | 'fat'>): string | null {
  const kcal = parseNutrient(form.kcal);
  const p = parseNutrient(form.protein);
  const c = parseNutrient(form.carbs);
  const f = parseNutrient(form.fat);
  if (kcal === null || p === null || c === null || f === null) return null;
  const expected = 4 * p + 4 * c + 9 * f;
  if (Math.abs(kcal - expected) <= Math.max(25, expected * 0.2)) return null;
  return `Calories look off: protein, carbs and fat add up to about ${Math.round(expected)} kcal, you typed ${Math.round(kcal)}. Check the label, or save as is.`;
}

/** The part of the sugars that is not added (shown as "Natural sugar"); null when it cannot be worked out. */
export function naturalSugar(form: Pick<CustomFoodForm, 'sugar' | 'addedSugar'>): number | null {
  const [sugar, added] = [parseNutrient(form.sugar), parseNutrient(form.addedSugar)];
  if (sugar === null || added === null || added > sugar) return null;
  return Math.round((sugar - added) * 10) / 10;
}

/**
 * The form checked and turned into the save_custom_food payload. Numbers are per 100 g (the database's limits are
 * repeated here so the message shows before the call). `existingId` edits a food (adds a version).
 */
export function customFoodPayload(
  form: CustomFoodForm,
  workspaceId: string,
  existingId?: string | null,
  barcode?: string | null,
): { food: Record<string, unknown> } | { errors: string[] } {
  const errors: string[] = [];
  // A barcode from a scan that missed: saved with the food so the next scan finds it. Left out, an edit keeps the saved one.
  if (barcode != null && !isValidBarcode(barcode)) return { errors: ['That barcode is not valid. Scan it again.'] };
  const name = form.name.trim();
  const brand = form.brand.trim();
  if (name === '') errors.push('Give the food a name.');
  else if (name.length > 120) errors.push('Keep the name to 120 characters.');
  if (brand.length > 80) errors.push('Keep the brand to 80 characters.');
  const food: Record<string, unknown> = { workspace_id: workspaceId, name, ...(brand ? { brand } : {}), ...(existingId ? { id: existingId } : {}), ...(barcode ? { barcode } : {}) };
  const keyOf: Record<string, string> = { kcal: 'kcal', protein: 'protein', carbs: 'carbs', fat: 'fat', fiber: 'fiber', sugar: 'sugar', satFat: 'sat_fat', sodium: 'sodium' };
  for (const f of NUMBER_FIELDS) {
    const text = form[f.key].trim();
    if (text === '') {
      if (f.required) errors.push(`${f.label} is needed (0 is fine).`);
      continue;
    }
    const n = parseNutrient(text);
    if (n === null || n > f.max) errors.push(`${f.label} must be a number between 0 and ${f.max}.`);
    else food[keyOf[f.key] as string] = n;
  }
  // Added sugars are stored beside the other extras (no new column).
  const addedText = form.addedSugar.trim();
  if (addedText !== '') {
    const added = parseNutrient(addedText);
    if (added === null || added > 100) errors.push('Added sugars must be a number between 0 and 100.');
    else food.micros = { addedSugar: added };
  }
  const g = form.servingGrams.trim();
  if (g === '' && form.servingLabel.trim() !== '') errors.push('Add the grams in one serving, or clear the serving name.');
  if (g !== '') {
    const grams = parseNutrient(g);
    const label = form.servingLabel.trim() || '1 serving';
    if (grams === null || grams < 1 || grams > 5000) errors.push('A serving is between 1 and 5000 grams.');
    else if (label.length > 40) errors.push('Keep the serving name to 40 characters.');
    else food.servings = [{ label, grams }];
  }
  // 100 g cannot hold more than 100 g of macros.
  const macros = ['protein', 'carbs', 'fat'].reduce((s, k) => s + (typeof food[k] === 'number' ? (food[k]) : 0), 0);
  if (macros > 100) errors.push('Protein, carbs and fat together cannot be more than 100 g in 100 g.');
  // Parts cannot outweigh the whole (hard errors, checked here only).
  const num = (k: string): number | null => (typeof food[k] === 'number' ? (food[k]) : null);
  const [fat, satFat, carbs, sugar, added] = [num('fat'), num('sat_fat'), num('carbs'), num('sugar'), (food.micros as { addedSugar?: number } | undefined)?.addedSugar ?? null];
  if (fat !== null && satFat !== null && satFat > fat) errors.push('Saturated fat cannot be more than total fat.');
  if (carbs !== null && sugar !== null && sugar > carbs) errors.push('Total sugars cannot be more than carbs.');
  if (sugar !== null && added !== null && added > sugar) errors.push('Added sugars cannot be more than total sugars.');
  else if (sugar === null && carbs !== null && added !== null && added > carbs) errors.push('Added sugars cannot be more than carbs.');
  return errors.length > 0 ? { errors } : { food };
}

// ---- Errors in plain words -----------------------------------------------------------------------------------------

/** What to tell the client when a food call failed (a Postgres code, the function's code, or no signal). */
export function foodErrorMessage(code: string | null | undefined, offline = false): string {
  if (offline) return "No signal. Check your connection and try again.";
  switch (code) {
    case 'PT429':
    case 'food_search_busy':
    case '429':
      return 'Too many requests. Try again in a minute.';
    case '54000':
      return 'A meal holds at most 30 foods. Add this to another meal.';
    case '42501':
      return "You can't change this any more. Pull down to refresh and try again.";
    case '22023':
      return 'That amount or serving is not valid.';
    case '23514':
      return 'That amount is too large. Lower it and try again.';
    case '23505':
      return 'You already saved a food for this barcode. Scan it to find it.';
    case 'not_configured':
    case 'quota_unavailable':
    case 'upstream_unavailable':
    case '502':
    case '503':
      return 'Food search is not available right now. Try again later, or use My foods.';
    case 'not_found':
      return 'Food not found.';
    default:
      return "Couldn't save that. Please try again.";
  }
}
