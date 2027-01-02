// One merged, ranked list for Add food search (regional, USDA and branded together, no source headings).
// Best first: exact name, name starts with the query, every query word found, then partial matches. For a query of two or
// more words, results matching only some of the words are dropped ("diet coke" must not show "Roll, diet"); if that would
// leave nothing, the best partial matches are shown instead. An exact name match ranks first, but a branded one only when no generic food's name starts with the query ("banana" lists "Banana, raw" before a branded "BANANA"; "diet coke" still lists the branded Diet Coke first); otherwise generic foods rank above branded; local (regional) rows stay ahead of USDA on equal scores.
import type { FoodSource } from '../nutrition/food-nutrients';
import { foodNorm, foodTokens } from './food-norm';

/** True when `a` and `b` differ by at most one inserted, deleted or changed letter. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** A query word is found when a name word starts with it, or (words of 4+ letters) starts with it give or take one typo. */
function wordFound(token: string, words: readonly string[]): boolean {
  return words.some((w) => w.startsWith(token) || (token.length >= 4 && [0, 1].some((k) => withinOneEdit(token, w.slice(0, token.length + k)))));
}

/** Match of a food name for a query: 4 exact, 3 prefix, 2 all words found, below 2 the share of words found; 0 none. */
export function nameMatchScore(query: string, name: string): number {
  const q = foodNorm(query);
  const n = foodNorm(name);
  const tokens = foodTokens(query);
  if (q === '' || n === '' || tokens.length === 0) return 0;
  if (n === q) return 4;
  if (n.startsWith(q)) return 3;
  const words = n.split(' ');
  const hits = tokens.filter((t) => wordFound(t, words)).length;
  return hits === tokens.length ? 2 : hits / tokens.length;
}

/** Every searched word is in the brand or the name: the food the person named ("Eggo" + "Protein waffles"). */
export function matchesEveryWord(query: string, name: string, brand?: string | null): boolean {
  const tokens = foodTokens(query);
  const words = foodNorm(`${brand ?? ''} ${name}`).split(' ');
  return tokens.length > 0 && tokens.every((t) => wordFound(t, words));
}

/** Ranks and trims search results (see the file header). Stable: equal scores keep local-first, then the incoming order. */
export function rankSearchResults<T>(query: string, items: readonly T[], pick: (item: T) => { name: string; local: boolean; branded?: boolean; brand?: string | null }): T[] {
  const multi = foodTokens(query).length > 1;
  // Two words or more: a word held by the brand counts too ("eggo waffles" against Eggo's "Protein waffles").
  const score = (p: { name: string; brand?: string | null }) => {
    const s = nameMatchScore(query, p.name);
    return multi && s < 2 && matchesEveryWord(query, p.name, p.brand) ? 2 : s;
  };
  const scored = items.map((item, i) => {
    const p = pick(item);
    return { item, i, local: p.local, branded: p.branded === true, len: foodNorm(p.name).length, s: score(p) };
  });
  const full = scored.filter((x) => x.s >= 2);
  const kept = multi && full.length > 0 ? full : scored;
  // Generic exact match first; a branded exact match also first unless a generic food starts with the query (the whole query at the start of the name, s >= 3: "Cake, ... dietary" is only a word-by-word match for "diet coke"); then a prefix/exact match above a partial one; then generic above branded; then best match; among prefix matches the shortest name ("Banana, raw") first.
  const genericPrefix = kept.some((x) => !x.branded && x.s >= 3);
  const top = (x: (typeof kept)[number]) => x.s === 4 && (!x.branded || !genericPrefix);
  const byLen = (a: (typeof kept)[number], b: (typeof kept)[number]) => (a.s >= 3 && a.s === b.s ? a.len - b.len : 0);
  return kept
    .sort((a, b) => Number(top(b)) - Number(top(a)) || Number(b.s >= 3) - Number(a.s >= 3) || Number(a.branded) - Number(b.branded) || b.s - a.s || byLen(a, b) || Number(b.local) - Number(a.local) || a.i - b.i)
    .map((x) => x.item);
}

/** The USDA FoodData Central id behind a search row: a ref food's source id 'usda:<digits>' or a hit's plain digits (also 'usda:<digits>'). */
function usdaIdOf(v: string | null | undefined): string | null {
  const m = /^(?:usda:)?(\d+)$/.exec(v ?? '');
  return m ? m[1]! : null;
}

export type RowIdentity = { versionId?: string | null; sourceId?: string | null; fdcId?: string | null; name?: string; brand?: string | null };

/** Stable keys for a search row: its saved version, its USDA id (ref source 'usda:<id>' and a live/cached hit's fdcId agree) and, for the Recent comparison, name plus brand. */
export function searchRowKeys(r: RowIdentity, withName = false): string[] {
  const keys: string[] = [];
  if (r.versionId) keys.push(`v:${r.versionId}`);
  const u = usdaIdOf(r.sourceId) ?? usdaIdOf(r.fdcId);
  if (u) keys.push(`usda:${u}`);
  if (withName && r.name) keys.push(`n:${foodNorm(r.name)}|${foodNorm(r.brand ?? '')}`);
  return keys;
}

/** Drops rows whose keys were already seen: in `shown` (what Recent lists above) or by an earlier row, so put local rows first and they win. */
export function dropShownDuplicates<T>(items: readonly T[], keysOf: (item: T) => string[], shown: Iterable<string> = []): T[] {
  const seen = new Set(shown);
  const out: T[] = [];
  for (const it of items) {
    const keys = keysOf(it);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(it);
  }
  return out;
}

const SOURCE_LINES: Partial<Record<FoodSource, string>> = {
  usda: 'Source: USDA FoodData Central',
  off: 'Source: Open Food Facts',
  custom: 'Source: your own food',
  recipe: 'Source: your recipe',
};

/** The one line on a food's detail screen naming where it comes from (credit text wins: TACO, Sovafit estimate, Open Food Facts). */
export function foodSourceLine(source: FoodSource, attribution: string | null): string | null {
  return attribution ?? SOURCE_LINES[source] ?? (source === 'ref' ? 'Source: Sovafit food database' : null);
}

/** "BANANA – BETTER'N PEANUT BUTTER" -> "Banana – Better'n Peanut Butter". Text that is not all capitals is left as written. */
export function titleCaseIfShouting(text: string): string {
  if (!/[A-Za-z]/.test(text) || text !== text.toUpperCase()) return text;
  return text.toLowerCase().replace(/(^|[\s\-–(/])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}
