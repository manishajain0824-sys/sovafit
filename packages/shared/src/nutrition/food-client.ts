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
import { storedMealType } from '../food/meal-type';
import { pieceFromServing, pieceServingLabel, pieceWord, pieceWordProblem, type FoodMode, type PieceChoice } from './piece-word';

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
  const blank = (['fiber', 'sugar', 'satFat', 'sodium'] as const).filter((k) => p[k] === null || p[k] === undefined);
  if (blank.length > 0) n.unknown = blank;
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

/** foods.kind. `community`: shared by a person for everyone (see community-food.ts). */
export type FoodRowKind = 'usda' | 'off' | 'custom' | 'ref' | 'community';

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
  kind: FoodRowKind,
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

export const AMOUNT_STEP = 0.5;
export const AMOUNT_MAX = 10000;

/**
 * One tap of + or - on the amount: to the next half in that direction (1 to 1.5; a typed 2.25 goes up to 2.5 and down
 * to 2), never above the database limit. The buttons stop at a half: - leaves a half, or a smaller typed amount such as
 * 0.25, as it is (it never raises it). An empty or unusable amount becomes a half.
 */
export function stepAmount(quantity: number, direction: 1 | -1): number {
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  if (q === 0) return AMOUNT_STEP;
  // Amounts have two decimals at most, so the rounding only takes away float noise (2.25 / 0.5 must be exactly 4.5).
  const halves = Math.round((q / AMOUNT_STEP) * 1e6) / 1e6;
  const next = (direction === 1 ? Math.floor(halves) + 1 : Math.ceil(halves) - 1) * AMOUNT_STEP;
  if (direction === -1 && next < AMOUNT_STEP) return q;
  return Math.min(AMOUNT_MAX, next);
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
    .replace(/\bMLT\b/gi, 'ml')
    // "1 pouch (26g) (26 g)": the same weight said twice is said once, as on the Edit meal line.
    .replace(/(\(\s*(\d+(?:\.\d+)?)\s*(g|ml)\s*\))\s*\(\s*\2\s*\3\s*\)$/i, '$1');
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
export type MealRef = { id: string; eatenAt: string; hasItems: boolean; empty?: boolean; mealType?: string | null };

/**
 * The meal an added food joins: an existing meal of that type on the day that already holds items (a photo or typed
 * meal would lose its numbers to the item sum, so those are never reused; an empty leftover meal is). `typeOf` names a meal's type from its time.
 */
export function pickTargetMeal<M extends MealRef>(type: DefaultMeal, meals: readonly M[], typeOf: (eatenAt: string) => string): M | null {
  return meals.find((m) => (m.hasItems || m.empty === true) && (storedMealType(m.mealType) ?? typeOf(m.eatenAt)) === type) ?? null;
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
  /** "Values per [per] [perUnit]": the amount the label's column is for (default 100). It also becomes "1 serving". */
  per: string;
  perUnit: PerUnit;
  /** A serving name kept from a food saved before the amount box ("1 bar"); '' for a new food. */
  servingLabel: string;
  /** The grams that name was saved for: it is kept only while the amount box still says this, in g. */
  servingFor: string;
  /** The mode that name was opened in, once the choice was switched ('' before): "1 bar" does not name an amount. */
  servingMode: FoodMode | '';
  /** What the numbers are for: `per` g or ml, or one piece (then `weight` is the amount). */
  mode: FoodMode;
  piece: PieceChoice;
  /** The word typed under "Your own word". */
  ownWord: string;
  /** Grams of one piece; needed in the piece mode. */
  weight: string;
};

/** g for solids, ml for drinks. A database row is per 100 g; 1 ml is counted as 1 g (no density). */
export type PerUnit = 'g' | 'ml';
export type CustomFoodField = keyof CustomFoodForm;

export const emptyCustomFoodForm = (): CustomFoodForm => ({
  name: '', brand: '', kcal: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', addedSugar: '', satFat: '', sodium: '', per: '100', perUnit: 'g', servingLabel: '', servingFor: '', servingMode: '',
  mode: 'amount', piece: 'piece', ownWord: '', weight: '',
});

/** Limits are per 100 g (the database's), checked after the conversion. `unit` is the value's own unit. */
const NUMBER_FIELDS: { key: CustomFoodField; dbKey: string; unit: string; max: number; required: boolean }[] = [
  { key: 'kcal', dbKey: 'kcal', unit: 'kcal', max: 1000, required: true },
  { key: 'protein', dbKey: 'protein', unit: 'g', max: 100, required: true },
  { key: 'carbs', dbKey: 'carbs', unit: 'g', max: 100, required: true },
  { key: 'fat', dbKey: 'fat', unit: 'g', max: 100, required: true },
  { key: 'fiber', dbKey: 'fiber', unit: 'g', max: 100, required: false },
  { key: 'sugar', dbKey: 'sugar', unit: 'g', max: 100, required: false },
  { key: 'satFat', dbKey: 'sat_fat', unit: 'g', max: 100, required: false },
  { key: 'sodium', dbKey: 'sodium', unit: 'mg', max: 40000, required: false },
];

const PER_MIN = 1;
const PER_MAX = 5000;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The "Values per" amount typed (1 to 5000, 2 decimals); null when it is not usable. */
export function parsePerAmount(text: string): number | null {
  const n = parseNutrient(text);
  if (n === null) return null;
  const r = round2(n);
  return r >= PER_MIN && r <= PER_MAX ? r : null;
}

/** A value typed for `per` g (or ml) as the database keeps it: per 100, 2 decimals. */
export const toPer100 = (value: number, per: number): number => round2((value * 100) / per);

/** A saved per-100 value shown for `per` g (or ml), 2 decimals (editing a food). */
export const fromPer100 = (value: number, per: number): number => round2((value * per) / 100);

// save_custom_food keeps kcal and sodium per 100 g to 1 decimal, everything else to 2.
const SAVED_DECIMALS: Partial<Record<CustomFoodField, number>> = { kcal: 1, sodium: 1 };
const roundTo = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

/** A value typed for `per` g as the database ends up keeping it (per 100, rounded like the server for that field). */
export const toPer100Saved = (key: CustomFoodField, value: number, per: number): number => roundTo((value * 100) / per, SAVED_DECIMALS[key] ?? 2);

/**
 * A saved per-100 value shown for `per` g when editing: the fewest decimals (0, 1 or 2) that save back to the same
 * stored number, so 110 kcal per 30 g (kept as 366.7) reopens as "110", not "110.01".
 */
export function perValueText(saved: number, per: number, key: CustomFoodField): string {
  const exact = (saved * per) / 100;
  const stored = roundTo(saved, SAVED_DECIMALS[key] ?? 2);
  for (const dp of [0, 1, 2]) {
    const v = roundTo(exact, dp);
    if (toPer100Saved(key, v, per) === stored) return String(v);
  }
  return String(roundTo(exact, 2));
}

/** The label of the serving the amount box makes: "1 serving (40 g)". */
export const servingLabelFor = (per: number, unit: PerUnit): string => `1 serving (${amountText(per)} ${unit})`;

/**
 * The food's default serving from the "Values per" amount: "1 serving (40 g)", shown that way when logging. None at
 * exactly 100 g, because every food already offers "100 g". `kept` (an older food's "1 bar" = 40 g) keeps its name only
 * while the amount is still those grams in g: "1 bar" for a new amount would make every later log wrong.
 */
export function defaultServing(per: number, unit: PerUnit, kept?: { label: string; grams: number } | null): { label: string; grams: number } | null {
  const name = kept?.label.trim() ?? '';
  if (name && kept?.grams === per && unit === 'g') return { label: name, grams: per };
  if (per === 100 && unit === 'g') return null;
  return { label: servingLabelFor(per, unit), grams: per };
}

/** The serving of a piece: "bar (40 g)". An older food's label ("1 bar") stays while its word and weight do, so Recent still finds it. */
function pieceServing(word: string, grams: number, kept: { label: string; grams: number }): { label: string; grams: number } {
  const was = kept.grams === grams ? pieceFromServing(kept) : null;
  return { label: was && pieceWord(was) === word ? kept.label : pieceServingLabel(word, grams), grams };
}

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

export type CustomFoodPayloadResult = { food: Record<string, unknown> } | { errors: string[]; fields: Partial<Record<CustomFoodField, string>> };

/**
 * The form checked and turned into the save_custom_food payload. Numbers are typed per `form.per` g (or ml) and saved
 * per 100 g (toPer100); the database's limits are checked on the converted values so the message shows before the
 * call. The amount becomes the default serving (defaultServing). `existingId` edits a food (adds a version).
 * `fields`: a short message under a field (an empty required one, a bad number). `errors`: problems with the whole food.
 */
export function customFoodPayload(form: CustomFoodForm, workspaceId: string, existingId?: string | null, barcode?: string | null): CustomFoodPayloadResult {
  const errors: string[] = [];
  const fields: Partial<Record<CustomFoodField, string>> = {};
  // A barcode from a scan that missed: saved with the food so the next scan finds it. Left out, an edit keeps the saved one.
  if (barcode != null && !isValidBarcode(barcode)) return { errors: ['That barcode is not valid. Scan it again.'], fields };
  const name = form.name.trim();
  const brand = form.brand.trim();
  if (name === '') fields.name = 'Give the food a name.';
  else if (name.length > 120) fields.name = 'Keep the name to 120 characters.';
  if (brand.length > 80) fields.brand = 'Keep the brand to 80 characters.';
  const food: Record<string, unknown> = { workspace_id: workspaceId, name, ...(brand ? { brand } : {}), ...(existingId ? { id: existingId } : {}), ...(barcode ? { barcode } : {}) };
  const word = form.mode === 'piece' ? pieceWord(form) : null;
  const per = parsePerAmount(word === null ? form.per : form.weight);
  if (word !== null) {
    const wordProblem = form.piece === 'own' ? pieceWordProblem(form.ownWord) : null;
    if (wordProblem) fields.ownWord = wordProblem;
    if (form.weight.trim() === '') fields.weight = `Enter the weight of 1 ${word} in grams.`;
    else if (per === null) fields.weight = `Type a weight from ${PER_MIN} to ${PER_MAX} g.`;
  } else if (per === null) fields.per = `Type an amount from ${PER_MIN} to ${PER_MAX}.`;
  const unit: PerUnit = word === null && form.perUnit === 'ml' ? 'ml' : 'g';
  // One number: blank (null), a field message, or the per-100 value. Without a usable amount nothing is converted.
  const read = (key: CustomFoodField, max: number, valueUnit: string, required: boolean): number | null => {
    const text = form[key].trim();
    if (text === '') {
      if (required) fields[key] = 'Needed (0 is fine).';
      return null;
    }
    const n = parseNutrient(text);
    if (n === null) {
      fields[key] = 'Type a number, like 12.5.';
      return null;
    }
    if (per === null) return null;
    const v = toPer100(n, per);
    if (v > max) {
      fields[key] = `That is more than ${max} ${valueUnit} per 100 ${unit}. Check it and ${word === null ? 'the amount above' : `the weight of 1 ${word}`}.`;
      return null;
    }
    return v;
  };
  for (const f of NUMBER_FIELDS) {
    const v = read(f.key, f.max, f.unit, f.required);
    if (v !== null) food[f.dbKey] = v;
  }
  // Added sugars are stored beside the other extras (no new column).
  const addedPer100 = read('addedSugar', 100, 'g', false);
  if (addedPer100 !== null) food.micros = { addedSugar: addedPer100 };
  if (per !== null) {
    const kept = { label: form.servingLabel, grams: parsePerAmount(form.servingFor) ?? Number.NaN };
    const serving = word === null ? defaultServing(per, unit, form.servingMode === 'piece' ? null : kept) : pieceServing(word, per, kept);
    // A too long own word already has its message; the amount box is not on screen then.
    if (serving && serving.label.length > 40) {
      if (!fields.ownWord) fields.per = 'Keep the serving name to 40 characters.';
    } else if (serving) food.servings = [serving];
  }
  // An amount cannot hold more than its own weight of macros (checked per 100 g).
  const macros = ['protein', 'carbs', 'fat'].reduce((s, k) => s + (typeof food[k] === 'number' ? (food[k]) : 0), 0);
  // 0.05 of slack: per-100 values are rounded, so 2.33 + 2.33 + 2.34 g in 7 g comes to 100.01.
  if (macros > 100.05) {
    const one = word === null ? null : `1 ${pieceServingLabel(word, per ?? 0)}`;
    errors.push(one ? `Protein, carbs and fat weigh more than ${one}. Check the weight.` : 'Protein, carbs and fat together cannot weigh more than the amount they are for.');
    // Also mark the three fields (the form shows field messages where they were typed; the message above sits below them).
    // At the untouched 100 the numbers may be per serving: say what to change, instead of only naming a number never typed.
    const amount = `${amountText(per ?? 100)} ${unit}`;
    const here = one
      ? `Together with the other two, this is more than ${one}.`
      : per === 100 && form.per.trim() === '100'
        ? `Together with the other two, this is more than the amount above (${amount}). If these numbers are for one serving, set "Values per" to its weight.`
        : `Together with the other two, this is more than the amount (${amount}).`;
    for (const k of ['protein', 'carbs', 'fat'] as const) fields[k] ??= here;
  }
  // Parts cannot outweigh the whole (hard errors, checked here only).
  const num = (k: string): number | null => (typeof food[k] === 'number' ? (food[k]) : null);
  const [fat, satFat, carbs, sugar, added] = [num('fat'), num('sat_fat'), num('carbs'), num('sugar'), (food.micros as { addedSugar?: number } | undefined)?.addedSugar ?? null];
  if (fat !== null && satFat !== null && satFat > fat) errors.push('Saturated fat cannot be more than total fat.');
  if (carbs !== null && sugar !== null && sugar > carbs) errors.push('Total sugars cannot be more than carbs.');
  if (sugar !== null && added !== null && added > sugar) errors.push('Added sugars cannot be more than total sugars.');
  else if (sugar === null && carbs !== null && added !== null && added > carbs) errors.push('Added sugars cannot be more than carbs.');
  return errors.length > 0 || Object.keys(fields).length > 0 ? { errors, fields } : { food };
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

/** The same, for Remove (or its Undo) on a list row: the answers about a meal, an amount or a barcode make no sense there. */
export function foodRemoveErrorMessage(code: string | null | undefined, offline = false): string {
  return foodErrorMessage(code === '54000' || code === '22023' || code === '23514' || code === '23505' ? null : code, offline);
}

/**
 * The same, for a food that failed to LOAD (Edit food, the food page): the save-only answers (a meal that is full, an amount
 * or serving that is not valid, a barcode already saved, "can't change this any more") make no sense there and read as
 * "Couldn't load that food. Try again." No signal, too many requests, search unavailable and not found keep their own words.
 */
export function foodLoadErrorMessage(code: string | null | undefined, offline = false): string {
  switch (offline ? 'offline' : code) {
    case 'offline':
    case 'PT429':
    case 'food_search_busy':
    case '429':
    case 'not_configured':
    case 'quota_unavailable':
    case 'upstream_unavailable':
    case '502':
    case '503':
    case 'not_found':
      return foodErrorMessage(code, offline);
    default:
      return "Couldn't load that food. Try again.";
  }
}
