// Search over the hand-made everyday food list. Groups, in this order:
//   recent   "Your foods": recent foods that match the typed words (exact or alias)
//   everyday every typed word is a word of the plain name
//   closest  every typed word matches an alias (synonym, other word order) or a word within one letter (typo)
//   similar  only some typed word matches a word of the name
// A food appears once, in the first group it qualifies for. Nothing that lacks a typed word is ever under "everyday".
// When nothing matches, the caller goes straight to the full database.

import type { EverydayFood } from './everyday-foods';

export type EverydayGroupKind = 'recent' | 'everyday' | 'closest' | 'similar';
export type EverydayGroup = { kind: EverydayGroupKind; entries: EverydayFood[] };
export type EverydaySearchResult = { groups: EverydayGroup[]; fallbackToFullDatabase: boolean };

function singular(w: string): string {
  if (w.length > 3 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function searchWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/%/g, ' percent ')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(singular);
}

/** True when a and b differ by at most one inserted, deleted, replaced or swapped letter. */
function withinOneLetter(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  if (restA.slice(1) === restB.slice(1)) return true; // replace
  if (restA.slice(1) === restB) return true; // a has an extra letter
  if (restA === restB.slice(1)) return true; // b has an extra letter
  return restA.length > 1 && restB.length > 1 && restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2);
}

function wordMatches(q: string, w: string, fuzzy: boolean): boolean {
  return q === w || (fuzzy && q.length >= 5 && w.length >= 5 && withinOneLetter(q, w));
}

function coversAll(query: string[], target: string[], fuzzy: boolean): boolean {
  return query.every((q) => target.some((w) => wordMatches(q, w, fuzzy)));
}

function coversAny(query: string[], target: string[]): boolean {
  return query.some((q) => q.length >= 3 && target.some((w) => wordMatches(q, w, true)));
}

export function searchEveryday(query: string, list: readonly EverydayFood[], recentIds: readonly string[] = []): EverydaySearchResult {
  const q = searchWords(query);
  const recentSet = new Set(recentIds);
  if (q.length === 0) {
    const recent = list.filter((f) => recentSet.has(f.id));
    return recent.length > 0
      ? { groups: [{ kind: 'recent', entries: recent }], fallbackToFullDatabase: false }
      : { groups: [], fallbackToFullDatabase: false };
  }

  const buckets: Record<EverydayGroupKind, EverydayFood[]> = { recent: [], everyday: [], closest: [], similar: [] };
  for (const f of list) {
    const nameWords = searchWords(f.displayName);
    const exact = coversAll(q, nameWords, false);
    const aliasHit = f.aliases.some((a) => coversAll(q, searchWords(a), true));
    const typoHit = coversAll(q, nameWords, true);
    if (recentSet.has(f.id) && (exact || aliasHit || typoHit)) buckets.recent.push(f);
    else if (exact) buckets.everyday.push(f);
    else if (aliasHit || typoHit) buckets.closest.push(f);
    else if (coversAny(q, nameWords)) buckets.similar.push(f);
  }

  const groups = (['recent', 'everyday', 'closest', 'similar'] as const)
    .filter((k) => buckets[k].length > 0)
    .map((kind) => ({ kind, entries: buckets[kind] }));
  return { groups, fallbackToFullDatabase: groups.length === 0 };
}
