// Ordering for food search results when the user has picked a food region (ISO 3166-1 alpha-2 codes, e.g. ['IN']).
// No region (null/empty) = today's order, untouched. With a region, matching regional rows get a boost, but nothing is ever dropped:
// global (e.g. USDA) results stay in the list, just lower.
// Mirrors the planned SQL `search_ref_foods` score: exact alias 3 / prefix 2 / token match, + 0.5 region + source weight.

import { foodNorm, foodTokens } from './food-norm';

export const REGION_BOOST = 0.5;
export const SOURCE_WEIGHTS: Readonly<Record<string, number>> = { sovafit: 0.2, national: 0.1 };

export type RankableFood = {
  name: string;
  aliases?: readonly string[];
  /** Regions the food belongs to; null/undefined/[] = global. */
  regions?: readonly string[] | null;
  /** 'sovafit' (Sovafit-made dish), 'national' (national table) or anything else (usda, off, custom: no weight). */
  source?: string;
};

/** Region codes tidied to upper-case two-letter codes; null when nothing valid is left (= no region). */
export function cleanRegions(regions: readonly string[] | null | undefined): string[] | null {
  const out = [...new Set((regions ?? []).map((r) => r.trim().toUpperCase()).filter((r) => /^[A-Z]{2}$/.test(r)))];
  return out.length > 0 ? out : null;
}

/** Text score of one string against the query (both normalised): exact 3, prefix 2, every query word starts a word 1.5, else share of words found (<1). */
function textScore(q: string, qTokens: readonly string[], candidate: string): number {
  if (candidate === '' || q === '') return 0;
  if (candidate === q) return 3;
  if (candidate.startsWith(q)) return 2;
  const words = candidate.split(' ');
  const hits = qTokens.filter((t) => words.some((w) => w.startsWith(t))).length;
  if (hits === qTokens.length) return 1.5;
  return hits / qTokens.length / 2;
}

/** Match score of a food for a query. With no region this is the text score only. */
export function foodSearchScore(query: string, food: RankableFood, userRegions: readonly string[] | null | undefined): number {
  const q = foodNorm(query);
  const qTokens = foodTokens(query);
  let text = textScore(q, qTokens, foodNorm(food.name));
  for (const a of food.aliases ?? []) text = Math.max(text, textScore(q, qTokens, foodNorm(a)));
  const regions = cleanRegions(userRegions);
  if (regions === null) return text;
  const own = cleanRegions(food.regions);
  const boost = own !== null && own.some((r) => regions.includes(r)) ? REGION_BOOST : 0;
  if (boost === 0) return text;
  return text + boost + (SOURCE_WEIGHTS[food.source ?? ''] ?? 0);
}

/** Sorts best first (stable: ties keep their incoming order). Never drops an item. With no region the list is returned in its given order. */
export function rankFoodsByRegion<T>(
  items: readonly T[],
  query: string,
  userRegions: readonly string[] | null | undefined,
  pick: (item: T) => RankableFood,
): T[] {
  if (cleanRegions(userRegions) === null) return [...items];
  return items
    .map((item, i) => ({ item, i, s: foodSearchScore(query, pick(item), userRegions) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}
