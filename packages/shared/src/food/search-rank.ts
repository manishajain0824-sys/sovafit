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

/** Ranks and trims search results (see the file header). Stable: equal scores keep local-first, then the incoming order. */
export function rankSearchResults<T>(query: string, items: readonly T[], pick: (item: T) => { name: string; local: boolean; branded?: boolean }): T[] {
  const scored = items.map((item, i) => {
    const p = pick(item);
    return { item, i, local: p.local, branded: p.branded === true, len: foodNorm(p.name).length, s: nameMatchScore(query, p.name) };
  });
  const multi = foodTokens(query).length > 1;
  const full = scored.filter((x) => x.s >= 2);
  const kept = multi && full.length > 0 ? full : scored;
  // Generic exact match first; a branded exact match also first unless a generic food starts with the query; then generic above branded; then best match; among prefix matches the shortest name ("Banana, raw") first.
  const genericPrefix = kept.some((x) => !x.branded && x.s >= 3);
  const top = (x: (typeof kept)[number]) => x.s === 4 && (!x.branded || !genericPrefix);
  const byLen = (a: (typeof kept)[number], b: (typeof kept)[number]) => (a.s >= 3 && a.s === b.s ? a.len - b.len : 0);
  return kept
    .sort((a, b) => Number(top(b)) - Number(top(a)) || Number(a.branded) - Number(b.branded) || b.s - a.s || byLen(a, b) || Number(b.local) - Number(a.local) || a.i - b.i)
    .map((x) => x.item);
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
