// Regional ("ref") foods in the phone's Add food: reading search_ref_foods rows, the credit line, the region choices,
// the phone-locale suggestion and the order of the result sections. Pure (no storage, no UI).
import { emptyNutrients, type ServingOption } from '../nutrition/food-nutrients';
import type { LoggableFood } from '../nutrition/food-client';
import { householdServing, householdUnitsFor, type FoodRegionCode } from './household-units';
import { cleanRegions } from './region-rank';

/** The credit shown under a Brazilian TACO food (TACO allows reproduction with the source cited). */
export const TACO_CREDIT = 'Source: Tabela Brasileira de Composição de Alimentos (TACO), NEPA/UNICAMP, 4th ed., 2011';
/** Shown under a Sovafit-made dish. */
export const SOVAFIT_ESTIMATE_CREDIT = 'Sovafit estimate, worked out from USDA ingredients';
/** The Open Government Licence v3.0 (UK CoFID 2021 is published under it). */
export const OGL_V3_URL = 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/';
/** Credit for the Indian dishes that use UK CoFID 2021 ingredient rows (paneer, fenugreek leaves, rohu). CoFID carbohydrate leaves out fibre. */
export const SOVAFIT_COFID_CREDIT =
  'Sovafit estimate, worked out from USDA and UK CoFID 2021 ingredients. Contains public sector information licensed under the Open Government Licence v3.0 (UK CoFID 2021, PHE/OHID). CoFID carbs exclude fibre.';
/** Slugs (sov-in:<slug>) of the dishes that use a CoFID ingredient (paneer, methi, rohu); regenerate with scripts/food-seed/india/dishes.csv. */
export const COFID_DISH_SLUGS: ReadonlySet<string> = new Set([
  'palak-paneer', 'paneer-butter-masala', 'kadai-paneer', 'shahi-paneer', 'matar-paneer', 'paneer-bhurji', 'paneer-tikka',
  'paneer-do-pyaza', 'chilli-paneer', 'navratan-korma', 'malai-kofta', 'methi-aloo', 'macher-jhol', 'paneer-paratha', 'methi-thepla',
]);

/** The food regions a person can pick, with the name shown in the setting and the chip. */
export const FOOD_REGIONS: ReadonlyArray<{ code: FoodRegionCode; name: string; foods: string }> = [
  { code: 'IN', name: 'India', foods: 'Indian' },
  { code: 'BR', name: 'Brazil', foods: 'Brazilian' },
  { code: 'TR', name: 'Turkey', foods: 'Turkish' },
];
export const MAX_FOOD_REGIONS = 3;

/** The supported food region for a phone's region code ('IN', 'br'), or null when there is none to suggest. */
export function suggestFoodRegion(deviceRegion: string | null | undefined): (typeof FOOD_REGIONS)[number] | null {
  const code = (deviceRegion ?? '').trim().toUpperCase();
  return FOOD_REGIONS.find((r) => r.code === code) ?? null;
}

/** The setting's value line: "India", "India, Brazil", or "Off". */
export function foodRegionsLabel(regions: readonly string[] | null | undefined): string {
  const names = (cleanRegions(regions) ?? []).map((c) => FOOD_REGIONS.find((r) => r.code === c)?.name ?? c);
  return names.length > 0 ? names.join(', ') : 'Off';
}

/** Adds or removes one region (at most MAX_FOOD_REGIONS); null when nothing is left (= no region). */
export function toggleFoodRegion(current: readonly string[] | null | undefined, code: string): string[] | null {
  const have = cleanRegions(current) ?? [];
  const c = code.trim().toUpperCase();
  const next = have.includes(c) ? have.filter((r) => r !== c) : [...have, c].slice(-MAX_FOOD_REGIONS);
  return next.length > 0 ? next : null;
}

/** One row of the search_ref_foods answer (as the database returns it). */
export type RefFoodRow = {
  food_id: string;
  version_id: string;
  name: string;
  brand: string | null;
  source_id: string;
  regions: string[] | null;
  score: number | string;
  kcal: number | string;
  protein_g: number | string;
  carbs_g: number | string;
  fat_g: number | string;
  fiber_g: number | string | null;
  servings: unknown;
};

export type RefFood = LoggableFood & { regions: string[]; sourceId: string; score: number };

const num = (v: unknown): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/** The credit line for a ref food, from its source id ('taco:123', 'sov-in:dal-tadka'); null for others. */
export function refAttribution(sourceId: string): string | null {
  if (sourceId.startsWith('taco:')) return TACO_CREDIT;
  if (sourceId.startsWith('sov-in:') && COFID_DISH_SLUGS.has(sourceId.slice('sov-in:'.length))) return SOVAFIT_COFID_CREDIT;
  if (sourceId.startsWith('sov-')) return SOVAFIT_ESTIMATE_CREDIT;
  return null;
}

/** The licence name inside the CoFID credit, shown as a link. */
const OGL_V3_NAME = 'Open Government Licence v3.0';
export interface CreditPart { text: string; href?: string }
/** A credit line split into pieces; the OGL v3 name carries its link (OGL_V3_URL). */
export function creditParts(line: string | null): CreditPart[] {
  if (!line) return [];
  const i = line.indexOf(OGL_V3_NAME);
  if (i < 0) return [{ text: line }];
  const parts: CreditPart[] = [];
  if (i > 0) parts.push({ text: line.slice(0, i) });
  parts.push({ text: OGL_V3_NAME, href: OGL_V3_URL });
  const rest = line.slice(i + OGL_V3_NAME.length);
  if (rest) parts.push({ text: rest });
  return parts;
}

function servingsOf(v: unknown): ServingOption[] {
  if (!Array.isArray(v)) return [];
  const out: ServingOption[] = [];
  for (const s of v) {
    const o = s as { label?: unknown; grams?: unknown } | null;
    if (o && typeof o.label === 'string' && o.label.trim() !== '' && num(o.grams) > 0) out.push({ label: o.label.trim(), grams: num(o.grams) });
  }
  return out;
}

/** search_ref_foods rows as loggable foods, in the order the database gave them. Rows without a name or ids are skipped. */
export function parseRefRows(rows: unknown): RefFood[] {
  if (!Array.isArray(rows)) return [];
  const out: RefFood[] = [];
  for (const r of rows as Partial<RefFoodRow>[]) {
    if (!r || typeof r.name !== 'string' || r.name.trim() === '' || typeof r.version_id !== 'string' || typeof r.food_id !== 'string') continue;
    const sourceId = typeof r.source_id === 'string' ? r.source_id : '';
    const brand = typeof r.brand === 'string' && r.brand.trim() !== '' ? r.brand.trim() : null;
    const per100g = { ...emptyNutrients(), kcal: num(r.kcal), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g), fiber: num(r.fiber_g) };
    if (r.fiber_g === null) per100g.unknown = ['fiber'];
    out.push({
      versionId: r.version_id,
      source: 'ref',
      attribution: refAttribution(sourceId),
      foodId: null,
      snapshot: { name: r.name.trim(), brand, source: 'ref', per100g, servings: servingsOf(r.servings) },
      regions: cleanRegions(r.regions) ?? [],
      sourceId,
      score: num(r.score),
    });
  }
  return out;
}

/**
 * The first serving of a food that is one of the region's household units, as "katori (bowl) ≈ 150 g"; null when none is.
 * Display only: the serving label saved with a logged item stays the food's own label.
 */
export function regionServingHint(servings: readonly ServingOption[], regions: readonly string[] | null | undefined): string | null {
  for (const code of cleanRegions(regions) ?? []) {
    for (const unit of householdUnitsFor(code)) {
      const s = servings.find((x) => x.label.trim().toLowerCase().replace(/^[\d\s.¼½¾/]+/, '') === unit.local.toLowerCase());
      const shown = s ? householdServing(unit, s.grams) : null;
      if (shown) return `1 ${shown.label} ≈ ${Math.round(shown.grams)} g`;
    }
  }
  return null;
}

/** Regional matches best first. The database score already carries the region boost (+0.5 and the source weight); ties keep the database order. */
export function orderRefFoods(foods: readonly RefFood[]): RefFood[] {
  return foods.map((f, i) => ({ f, i })).sort((a, b) => b.f.score - a.f.score || a.i - b.i).map((x) => x.f);
}

/**
 * Drops USDA search hits that a ref food already covers (ref rows carry source_id 'usda:<fdcId>'): the ref row wins.
 * Only the exact 'usda:<digits>' form counts, so 'taco:171077' never matches.
 */
export function dropUsdaDuplicates<H extends { fdcId: string }>(refs: readonly { sourceId: string }[], hits: readonly H[]): H[] {
  const ids = new Set<string>();
  for (const r of refs) {
    const m = /^usda:(\d+)$/.exec(r.sourceId);
    if (m) ids.add(m[1]!);
  }
  return ids.size === 0 ? [...hits] : hits.filter((h) => !ids.has(h.fdcId));
}
