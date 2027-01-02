import { certainZeros, partsOfZero } from '@caltracker/shared';
import type { FoodSnapshot, Nutrients, ServingOption } from '@caltracker/shared';

// Turns USDA FoodData Central and Open Food Facts records into the shared snapshot shape (per 100 g). Anything that
// would not pass public.cache_external_food (numbers out of range, no name) is dropped here, so a bad upstream record
// never reaches the database. Pure functions: no network, no storage.

/** The four label numbers a source may leave out. */
type Optional = 'fiber' | 'sugar' | 'satFat' | 'sodium';
/** A USDA or Open Food Facts food: null is "the source does not say", never 0 (the app shows a dash for it). */
export type ImportedFood = Omit<FoodSnapshot, 'per100g'> & { per100g: Omit<Nutrients, Optional | 'unknown'> & Record<Optional, number | null> };

export const MAX_NAME = 120;
export const MAX_BRAND = 80;
const MAX_LABEL = 40;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // Collapse whitespace and control characters, then cut to the column limit.
  const s = v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max).trim();
  return s.length > 0 ? s : null;
}

/** One brand, from a free-text list ("Nestle, Maggi"): the first entry. */
const brandOf = (v: unknown) => text(typeof v === 'string' ? v.split(',')[0] : v, MAX_BRAND);

const within = (n: number | null, lo: number, hi: number): n is number => n !== null && n >= lo && n <= hi;

export type Core = { kcal: number; protein: number; carbs: number; fat: number };

function build(
  name: string | null,
  brand: string | null,
  source: 'usda' | 'off',
  v: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null; sugar: number | null; satFat: number | null; sodium: number | null },
  micros: Record<string, number | null>,
  servings: ServingOption[],
): ImportedFood | null {
  if (!name || !within(v.kcal, 0, 1000)) return null;
  const protein = v.protein ?? 0;
  const carbs = v.carbs ?? 0;
  const fat = v.fat ?? 0;
  if (!within(protein, 0, 100) || !within(carbs, 0, 100) || !within(fat, 0, 100)) return null;
  // A part the source leaves out is 0 when the source itself gives the whole as exactly 0. A given number always wins.
  const parts = partsOfZero(v);
  const part = (k: 'fiber' | 'sugar' | 'addedSugar' | 'satFat', n: number | null | undefined) => n ?? (parts.includes(k) ? 0 : null);
  const opt = (n: number | null, hi: number, dp: number) => (within(n, 0, hi) ? round(n, dp) : null);
  const cleanMicros: Record<string, number> = {};
  for (const [k, n] of Object.entries({ ...micros, addedSugar: part('addedSugar', micros.addedSugar) })) if (within(n, 0, 1_000_000)) cleanMicros[k] = round(n, 2);
  // Added sugars cannot exceed the total sugars (or the carbs when sugars are missing): a bad upstream value is dropped, not cached.
  if (cleanMicros.addedSugar !== undefined) {
    const cap = within(v.sugar, 0, 100) ? v.sugar : carbs;
    if (cleanMicros.addedSugar > cap) delete cleanMicros.addedSugar;
  }
  const per100g: ImportedFood['per100g'] = {
    kcal: round(v.kcal, 1),
    protein: round(protein, 2),
    carbs: round(carbs, 2),
    fat: round(fat, 2),
    fiber: opt(part('fiber', v.fiber), 100, 2),
    sugar: opt(part('sugar', v.sugar), 100, 2),
    satFat: opt(part('satFat', v.satFat), 100, 2),
    sodium: opt(v.sodium, 40000, 1),
    micros: cleanMicros,
  };
  return { name, brand, source, per100g, servings: servings.slice(0, 20) };
}

function serving(label: unknown, grams: unknown): ServingOption | null {
  const l = text(label, MAX_LABEL);
  const g = num(grams);
  return l && g !== null && g > 0 && g <= 5000 ? { label: l, grams: round(g, 2) } : null;
}

// --- USDA -------------------------------------------------------------------------------------------------------

// Nutrient ids in FoodData Central. 1008 is energy in kcal; Foundation foods may only carry the Atwater ids.
const FDC_ENERGY = [1008, 2047, 2048];
const FDC = {
  protein: 1003, fat: 1004, carbs: 1005, fiber: 1079, sugar: 2000, sugarAlt: 1063, satFat: 1258, sodium: 1093,
  addedSugar: 1235, potassium: 1092, calcium: 1087, iron: 1089, vitaminC: 1162, vitaminD: 1114, cholesterol: 1253,
} as const;

/** id → amount per 100 g, from either shape (search: {nutrientId, value}; detail: {nutrient: {id, unitName}, amount}). */
function fdcAmounts(list: unknown): Map<number, number> {
  const out = new Map<number, number>();
  if (!Array.isArray(list)) return out;
  for (const n of list.slice(0, 200)) {
    if (!isObj(n)) continue;
    const nut = isObj(n.nutrient) ? n.nutrient : null;
    const id = num(nut ? nut.id : n.nutrientId);
    const unit = String((nut ? nut.unitName : n.unitName) ?? '').toLowerCase();
    const amount = num(nut ? n.amount : n.value);
    if (id === null || amount === null) continue;
    // Energy in kJ would be read as kcal: keep only kcal rows for the energy ids.
    if (FDC_ENERGY.includes(id) && unit !== 'kcal') continue;
    if (!out.has(id)) out.set(id, amount);
  }
  return out;
}

function fdcServings(f: Record<string, unknown>): ServingOption[] {
  const out: ServingOption[] = [];
  const size = num(f.servingSize);
  const unit = String(f.servingSizeUnit ?? '').toLowerCase();
  if (size !== null && (unit === 'g' || unit === 'grm' || unit === 'ml' || unit === 'mlt')) {
    // Branded foods: the label serving. Millilitres count as grams (water-like, a common approximation) but are still
    // called millilitres, so a 250 ml drink does not read "250 g".
    const label = text(f.householdServingFullText, MAX_LABEL - 12);
    const u = unit === 'ml' || unit === 'mlt' ? 'ml' : 'g';
    const s = serving(label ? `${label} (${round(size, 1)} ${u})` : `${round(size, 1)} ${u}`, size);
    if (s) out.push(s);
  }
  if (Array.isArray(f.foodPortions)) {
    for (const p of f.foodPortions.slice(0, 30)) {
      if (!isObj(p)) continue;
      const g = num(p.gramWeight);
      // FNDDS/SR portions: modifier is often a numeric code ("10118"); the words are in portionDescription ("1 cup, mashed"),
      // which already carries the amount. Otherwise "amount modifier"/unit name, else just the grams.
      const desc = text(p.portionDescription, MAX_LABEL);
      const mod = text(p.modifier, 30) ?? (isObj(p.measureUnit) ? text(p.measureUnit.name, 30) : null);
      const words = (v: string | null) => (v && v !== 'undetermined' && !/^quantity not specified$/i.test(v) && !/^[\d\s.,-]+$/.test(v) ? v : null);
      const label = words(desc) ?? (words(mod) ? `${round(num(p.amount) ?? 1, 2)} ${words(mod)}` : g !== null ? `${round(g, 1)} g` : null);
      const s = serving(label, g);
      if (s && !out.some((o) => o.label === s.label)) out.push(s);
    }
  }
  return out;
}

/** The food's category, from either shape (search: a string; detail: { description }). */
function usdaCategory(f: Record<string, unknown>): string {
  const c = isObj(f.foodCategory) ? f.foodCategory.description : f.foodCategory;
  return typeof c === 'string' ? c : '';
}

/** A USDA food (from /food/{id} or one search hit) as a snapshot; null when it is unusable. */
export function usdaSnapshot(f: unknown): ImportedFood | null {
  if (!isObj(f)) return null;
  const a = fdcAmounts(f.foodNutrients);
  const energy = FDC_ENERGY.map((id) => a.get(id)).find((v) => v !== undefined) ?? null;
  const g = (id: number) => a.get(id) ?? null;
  // Only USDA's own analysed foods: a branded label (every barcode food) is never judged by its name.
  const zeros = f.dataType === 'Foundation' || f.dataType === 'SR Legacy'
    ? certainZeros({ category: usdaCategory(f), name: text(f.description, MAX_NAME) ?? '', carbs: g(FDC.carbs) })
    : [];
  const orZero = (k: 'fiber' | 'satFat', id: number) => g(id) ?? (zeros.includes(k) ? 0 : null);
  return build(
    text(f.description, MAX_NAME),
    text(f.brandName, MAX_BRAND) ?? text(f.brandOwner, MAX_BRAND),
    'usda',
    {
      kcal: energy, protein: g(FDC.protein), carbs: g(FDC.carbs), fat: g(FDC.fat), fiber: orZero('fiber', FDC.fiber),
      sugar: g(FDC.sugar) ?? g(FDC.sugarAlt), satFat: orZero('satFat', FDC.satFat), sodium: g(FDC.sodium),
    },
    {
      addedSugar: g(FDC.addedSugar), potassium: g(FDC.potassium), calcium: g(FDC.calcium), iron: g(FDC.iron), vitaminC: g(FDC.vitaminC),
      vitaminD: g(FDC.vitaminD), cholesterol: g(FDC.cholesterol),
    },
    fdcServings(f),
  );
}

/** FDC id as a safe digit string, or null. */
export function usdaId(f: unknown): string | null {
  const id = isObj(f) ? num(f.fdcId) : null;
  return id !== null && Number.isInteger(id) && id > 0 && id < 1e12 ? String(id) : null;
}

export type SearchHit = { fdc_id: string; name: string; brand: string | null; kcal: number; protein: number; carbs: number; fat: number };

/** True for a USDA search answer that has the foods list (an empty list is a real "no results"; a missing one is a broken answer). */
export function isUsdaSearchBody(body: unknown): boolean {
  return isObj(body) && Array.isArray(body.foods);
}

/**
 * One barcode, one key: UPC-A (12 digits) and EAN-13 (the same code with a leading 0) are the same product, so both read
 * as the 13-digit form (shorter EAN-8 and other lengths: zero-padded the same way).
 */
export function canonicalBarcode(code: string): string {
  return code.replace(/^0+/, '').padStart(13, '0');
}

/** A US (or Canadian) product code: UPC-A, so a 0 in front of its 13 digits. Short codes padded with zeros are not. */
export function isUsBarcode(canonical: string): boolean {
  return canonical.startsWith('0') && !canonical.startsWith('00000');
}

/** The trimmed list for the phone: at most `max` hits, ~100 bytes each. Unusable records are skipped. */
export function usdaSearchHits(body: unknown, max = 25): { hits: SearchHit[]; total: number } {
  if (!isObj(body) || !Array.isArray(body.foods)) return { hits: [], total: 0 };
  const hits: SearchHit[] = [];
  for (const f of body.foods.slice(0, max)) {
    const id = usdaId(f);
    const s = usdaSnapshot(f);
    if (!id || !s) continue;
    hits.push({ fdc_id: id, name: s.name, brand: s.brand, kcal: s.per100g.kcal, protein: s.per100g.protein, carbs: s.per100g.carbs, fat: s.per100g.fat });
  }
  const total = num(body.totalHits);
  return { hits, total: total !== null && total >= 0 ? Math.floor(total) : hits.length };
}

/** From a Branded search: the hit whose gtinUpc is this barcode (leading zeros ignored), as a usda food. */
export function usdaBarcodeMatch(body: unknown, code: string): { id: string; snapshot: ImportedFood } | null {
  if (!isObj(body) || !Array.isArray(body.foods)) return null;
  const strip = (s: string) => s.replace(/^0+/, '');
  for (const f of body.foods.slice(0, 25)) {
    if (!isObj(f) || typeof f.gtinUpc !== 'string' || strip(f.gtinUpc) !== strip(code)) continue;
    const id = usdaId(f);
    const snapshot = usdaSnapshot(f);
    if (id && snapshot) return { id, snapshot };
  }
  return null;
}

// --- Open Food Facts --------------------------------------------------------------------------------------------

/** The fields requested from OFF; keeps the response small. */
export const OFF_FIELDS = 'code,product_name,brands,nutriments,serving_size,serving_quantity';

/**
 * True when an Open Food Facts product's own numbers disagree: the energy in kJ is not the energy in kcal, or the protein,
 * carbohydrate and fat hold far more energy than it states (volunteers type label numbers into the wrong column). Less
 * energy in the macros is normal (alcohol), and fibre and polyols are left out of the carbohydrate.
 */
export function offContradicts(p: unknown): boolean {
  if (!isObj(p) || !isObj(p.nutriments)) return false;
  const n = p.nutriments;
  const v = (k: string) => num(n[`${k}_100g`]);
  const kcal = v('energy-kcal');
  if (kcal === null) return false;
  const kj = v('energy-kj') ?? v('energy');
  if (kj !== null && Math.abs(kj / 4.184 - kcal) > Math.max(15, 0.25 * Math.max(kj / 4.184, kcal))) return true;
  const carbs = Math.max(0, (v('carbohydrates') ?? 0) - (v('fiber') ?? 0) - (v('polyols') ?? 0));
  const macros = 4 * (v('proteins') ?? 0) + 4 * carbs + 9 * (v('fat') ?? 0);
  return macros > kcal + Math.max(50, 0.5 * kcal);
}

/** An OFF product (the `product` of /api/v2/product/{code}) as a snapshot; null when it has no name or no energy. */
export function offSnapshot(p: unknown): ImportedFood | null {
  if (!isObj(p)) return null;
  const n = isObj(p.nutriments) ? p.nutriments : {};
  const v = (k: string) => num(n[`${k}_100g`]);
  const kj = v('energy');
  const kcal = v('energy-kcal') ?? (kj !== null ? kj / 4.184 : null);
  const scale = (x: number | null, f: number) => (x === null ? null : x * f);
  const servings: ServingOption[] = [];
  const q = num(p.serving_quantity) ?? (typeof p.serving_quantity === 'string' ? Number(p.serving_quantity) : null);
  const label = text(p.serving_size, MAX_LABEL);
  const s = q !== null && Number.isFinite(q) ? serving(label ?? `${round(q, 1)} g`, q) : null;
  if (s) servings.push(s);
  return build(
    text(p.product_name, MAX_NAME),
    brandOf(p.brands),
    'off',
    {
      kcal, protein: v('proteins'), carbs: v('carbohydrates'), fat: v('fat'), fiber: v('fiber'), sugar: v('sugars'),
      satFat: v('saturated-fat'), sodium: scale(v('sodium'), 1000),
    },
    {
      // OFF lists these in grams per 100 g: mg = ×1000, mcg = ×1,000,000. Added sugars stay in grams.
      addedSugar: v('added-sugars'),
      potassium: scale(v('potassium'), 1000), calcium: scale(v('calcium'), 1000), iron: scale(v('iron'), 1000),
      vitaminC: scale(v('vitamin-c'), 1000), vitaminD: scale(v('vitamin-d'), 1e6), cholesterol: scale(v('cholesterol'), 1000),
    },
    servings,
  );
}

/** The payload cache_external_food expects (snake_case food fields + kind and source_id). */
export function cachePayload(kind: 'usda' | 'off', sourceId: string, s: ImportedFood, fetchedAt: string) {
  const n = s.per100g;
  return {
    kind, source_id: sourceId, fetched_at: fetchedAt, name: s.name, brand: s.brand,
    kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber, sugar: n.sugar, sat_fat: n.satFat,
    sodium: n.sodium, micros: n.micros, servings: s.servings,
  };
}

/** The cache key for a search term: trimmed, lowercase, runs of whitespace collapsed to one space. */
export function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Characters USDA's search reads as query syntax (it is Lucene-style: grouping, phrase, field, wildcard, regex, range,
 * boost, fuzzy, escape, boolean). USDA documents that an unmatched bracket is an error, and the search answers 400, so a
 * term typed mid-word ("Kadhi (no") failed. People type food names, not operators, so each becomes a space.
 */
const FDC_SYNTAX = /[+\-=&|<>!(){}[\]^"~*?:\\/]/g;

/** The term sent to USDA and used as the search cache key: plain words only, normalized. May be empty. */
export function fdcSearchTerm(q: string): string {
  return normalizeQuery(q.replace(FDC_SYNTAX, ' '));
}
