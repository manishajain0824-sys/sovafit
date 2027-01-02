// Add food search, local first: regional (ref) foods show as soon as they are in and never wait for USDA. USDA / branded
// results are added when (and if) they arrive (order: mergeSearchResults). Pure orchestration (the two searches are passed in), so it is unit-tested.
import { amountLabel, compactMacroLine, nutrientsForServings, defaultAmountFor, dropShownDuplicates, dropUsdaDuplicates, foodTokens, matchesEveryWord, rankSearchResults, searchRowKeys, servingChoices, startingAmount, type FoodHit, IsoDate, LoggableFood, RefFood, type ServingOption } from '@caltracker/shared';
import type { ListedFood, NewItem } from './food-items-api';
import { createOneAtATime } from './one-at-a-time';

/** Pause before the one silent retry of the USDA search. */
export const SEARCH_RETRY_PAUSE_MS = 600;
/** The regional (Sovafit) search is given this long, like the server's own 8 s; after that the list goes on without it. */
export const LOCAL_GIVE_UP_MS = 8000;

/**
 * Worth one more silent try: a lost signal, or the function's 502 (upstream_unavailable | cache_failed) / a gateway 504.
 * Never busy (429), not configured (503), sign-in (401) or a bad request (400): trying again would not change them.
 */
export function isRetryableSearchError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { code, offline } = e as { code?: unknown; offline?: unknown };
  if (offline === true) return true;
  return code === 'upstream_unavailable' || code === 'cache_failed' || code === '502' || code === '504';
}

/** The regional (ref) search for one screen: one at a time, newest text and regions last (see one-at-a-time.ts). */
export function createRefSearchGate(search: (q: string, regions: readonly string[] | null) => Promise<RefFood[]>, slowMs?: number) {
  return createOneAtATime<RefFood[], readonly string[] | null | undefined>((q, r) => search(q, r ?? null), regionsKey, slowMs);
}

export type SearchCallbacks = {
  /**
   * Regional matches (possibly none). Called once, as soon as the local search answers. `answered` is false when it
   * failed or was still out after 8 s: then `foods` is empty and nobody knows whether Sovafit has the food.
   */
  onLocal: (foods: RefFood[], answered: boolean) => void;
  /** USDA / branded matches. */
  onUsda: (hits: FoodHit[]) => void;
  onUsdaError: (e: unknown) => void;
  /** False once the search was replaced or the screen left: nothing more is reported. */
  alive: () => boolean;
};

/**
 * Starts both searches at once. The local one is reported first and its failure never hides USDA; USDA being slow or
 * failing never holds back the local results. A USDA answer that comes in first is kept until the local one is in, so
 * the local rows are always reported first. mergeSearchResults puts USDA rows below them (search steps, MJ 24 Dec),
 * except that for two words or more a food holding every word goes above part matches (Luis's bug, 2 Jan). A local
 * search that fails, or is still out after `localGiveUpMs` (8 s), is reported as "did not answer" and its late answer
 * is dropped, so USDA rows never wait longer and a late regional row never pushes them down. Returns when both have finished (the screen
 * does not wait for it).
 */
export function runLocalFirstSearch(
  term: string,
  searches: { ref: (q: string) => Promise<RefFood[]>; usda: (q: string) => Promise<FoodHit[]> },
  cb: SearchCallbacks,
  retryPauseMs: number = SEARCH_RETRY_PAUSE_MS,
  localGiveUpMs: number = LOCAL_GIVE_UP_MS,
): Promise<void> {
  const local = new Promise<void>((done) => {
    let told = false;
    // Told once: the answer, or "did not answer" (a failure, or still out after `localGiveUpMs`). Whatever comes later is dropped.
    const tell = (foods: RefFood[], answered: boolean) => {
      if (told) return;
      told = true;
      clearTimeout(giveUp);
      if (cb.alive()) cb.onLocal(foods, answered);
      done();
    };
    const giveUp = setTimeout(() => tell([], false), localGiveUpMs);
    // A failed regional search never hides USDA: the list has no regional rows, and the screen knows it was not an answer.
    searches.ref(term).then((foods) => tell(foods, true), () => tell([], false));
  });
  // USDA is sometimes slow on a first search: one silent second try for a lost signal or a 502/504, then the error shows.
  const usdaOnce = (): Promise<FoodHit[]> =>
    searches.usda(term).catch(async (e: unknown) => {
      if (!isRetryableSearchError(e) || !cb.alive()) throw e;
      await new Promise((r) => setTimeout(r, retryPauseMs));
      if (!cb.alive()) throw e;
      return searches.usda(term);
    });
  const usda = usdaOnce().then(
    async (hits) => {
      await local;
      if (cb.alive()) cb.onUsda(hits);
    },
    async (e: unknown) => {
      await local;
      if (cb.alive()) cb.onUsdaError(e);
    },
  );
  return Promise.all([local, usda]).then(() => undefined);
}

export type SearchPhase = { localDone: boolean; usdaDone: boolean; usdaError: boolean; localCount: number; usdaCount: number; /** The Sovafit search did not answer (failed or timed out). */ localFailed?: boolean };

/**
 * What the list shows under the local rows: the "Searching more…" row, the USDA rows, an error, or the empty line.
 * When the Sovafit search did not answer and USDA found nothing, that is an error (with Retry), never "no matches":
 * nobody looked in the Sovafit foods.
 */
export function usdaState(p: SearchPhase): 'searching' | 'error' | 'results' | 'empty' | 'none' {
  if (p.usdaError) return 'error';
  if (!p.usdaDone) return 'searching';
  if (p.usdaCount > 0) return 'results';
  if (p.localFailed) return 'error';
  return p.localCount === 0 ? 'empty' : 'none';
}

export const SEARCH_FAILED = "Couldn't search foods. Please try again.";

/**
 * The line beside Retry when the search state is 'error'. `usdaError`: USDA's own message, when USDA failed.
 * "USDA foods didn't answer." is only said when the Sovafit search DID answer; when it did not, the whole search failed.
 */
export function searchFailureLine(p: { localFailed: boolean; rowsShown: boolean; usdaError: string | null }): string {
  if (p.localFailed) return p.rowsShown || p.usdaError === null ? SEARCH_FAILED : p.usdaError;
  return p.rowsShown ? 'USDA foods didn’t answer.' : (p.usdaError ?? "Couldn't search foods.");
}

/** The regions as one stable string (so an effect only re-runs when the choice really changes, not on a new array with the same codes). */
export const regionsKey = (regions: readonly string[] | null | undefined): string => (regions === undefined ? '?' : (regions ?? []).join(','));

/** Keeps the previous array when `next` holds the same codes, so refocusing the screen does not look like a change. */
export function keepSameRegions<T extends readonly string[] | null | undefined>(prev: T, next: T): T {
  return regionsKey(prev) === regionsKey(next) ? prev : next;
}

/** The `q` route param ("Search foods for 'banana'" on Add a meal) as the starting text of the search box. */
export function initialQuery(q: string | string[] | undefined): string {
  const v = (Array.isArray(q) ? q[0] : q) ?? '';
  return v.trim().slice(0, 100);
}

/** The day a quick add goes to: the day passed in, else the one chosen on Add a meal, else today; never a future day. */
export function quickAddDay(param: string | undefined, targetDay: IsoDate | undefined, today: IsoDate, isDay: (s: string) => boolean): IsoDate {
  const d = (param && isDay(param) ? param : targetDay);
  return d && d <= today ? d : today;
}

/**
 * The food with the person's saved packet serving added to its serving list (a Recent / Favourite saved at "Packet (34 g)"
 * then keeps its amount, its "+" and its numbers). The same food unchanged when there is no packet or it is there already.
 */
export function withPacketServing<F extends LoggableFood>(food: F, foodId: string, packets: Readonly<Record<string, ServingOption>>): F {
  const p = packets[foodId];
  if (!p || food.snapshot.servings.some((s) => s.label.toLowerCase() === p.label.toLowerCase())) return food;
  return { ...food, snapshot: { ...food.snapshot, servings: [...food.snapshot.servings, p] } };
}

/** A food read for the serving box, once the saved packets are back too, so it never opens at the wrong amount. */
export async function withPacketsRead<F extends LoggableFood>(food: Promise<F>, foodId: string, packets: Promise<Readonly<Record<string, ServingOption>>>): Promise<F> {
  const [f, p] = await Promise.all([food, packets]);
  return withPacketServing(f, foodId, p);
}

/** What the "+" on a recent food adds: the serving and amount used last time (as the detail screen would start); null when none is known (no "+" shown). */
export function recentQuickAdd(food: LoggableFood, key: string): NewItem | null {
  const start = startingAmount(servingChoices(food.snapshot.servings), food.last);
  return start.servingLabel ? { versionId: food.versionId, servingLabel: start.servingLabel, quantity: start.quantity, key } : null;
}

/**
 * What the "+" on a My foods row adds. My foods carry no last amount, so it is taken from the same food's Recent (or
 * Favourite) row when there is one; otherwise the first serving at the amount the detail screen starts with (100 for
 * grams, 1 for a cup or a piece). Null only when the food has no serving at all (no "+" shown).
 */
export function myFoodQuickAdd(food: LoggableFood, logged: readonly ListedFood[], key: string, choicesOf: typeof servingChoices = servingChoices): NewItem | null {
  const choices = choicesOf(food.snapshot.servings);
  const last = food.last ?? (food.foodId ? logged.find((r) => r.dbFoodId === food.foodId)?.last : undefined);
  const start = startingAmount(choices, last);
  if (start.servingLabel) return { versionId: food.versionId, servingLabel: start.servingLabel, quantity: start.quantity, key };
  const first = choices[0];
  return first ? { versionId: food.versionId, servingLabel: first.label, quantity: defaultAmountFor(first.label), key } : null;
}

/** How long "Added … Undo" stays on screen. */
export const UNDO_MS = 5000;

/** Removes the exact item a quick add made (found by its add key); false when it was already gone. */
export async function undoQuickAdd(deps: { findItemId: (mealId: string, key: string) => Promise<string | null>; remove: (itemId: string) => Promise<void> }, mealId: string, key: string): Promise<boolean> {
  const id = await deps.findItemId(mealId, key);
  if (!id) return false;
  await deps.remove(id);
  return true;
}

/** `tidy` deletes the meal when nothing is left in it, so its plan slot is open again; a meal with anything in it stays. */
export type UndoDeps = { findItemId: (mealId: string, key: string) => Promise<string | null>; remove: (itemId: string) => Promise<void>; tidy: (mealId: string) => Promise<void> };

/** Also after a failure: the delete may have arrived without its answer. Not waited for then, so the message comes at once. */
async function tidyAfterUndo(deps: UndoDeps, mealId: string, wait: boolean): Promise<void> {
  const done = deps.tidy(mealId).catch(() => undefined); // the food is out: an empty meal left is no reason to say it failed
  if (wait) await done;
}

/**
 * undoQuickAdd that never leaves the person guessing: ok, or plain words saying the food is still in the meal (not found,
 * or the call failed). The caller reloads the day either way so the screen shows what is really there.
 */
export async function undoQuickAddSafely(
  deps: UndoDeps,
  mealId: string,
  key: string,
  mealName: string,
): Promise<{ ok: true } | { ok: false; text: string }> {
  try {
    const removed = await undoQuickAdd(deps, mealId, key);
    await tidyAfterUndo(deps, mealId, true);
    if (removed) return { ok: true };
    return { ok: false, text: 'Already removed.' }; // not found: it is not in the meal, so do not send them looking for it
  } catch {
    void tidyAfterUndo(deps, mealId, false);
    return { ok: false, text: `Couldn't undo. Remove it from ${mealName} instead.` };
  }
}

/** Undo of several foods added at once, one after another: the database adds the meal's total up again after each delete, and
 * deletes side by side can leave it too high. Every one is tried, and foods already gone are fine. False text = some are still there. */
export async function undoFoodsSafely(
  deps: UndoDeps,
  mealId: string,
  keys: readonly string[],
  mealName: string,
): Promise<{ ok: true } | { ok: false; text: string }> {
  let left = 0;
  for (const k of keys) await undoQuickAdd(deps, mealId, k).catch(() => (left += 1));
  await tidyAfterUndo(deps, mealId, left === 0);
  if (left === 0) return { ok: true };
  return { ok: false, text: left === keys.length ? `Couldn't undo. Remove the foods from ${mealName} instead.` : `Couldn't undo everything. Check ${mealName} and remove what is left.` };
}

export type MergedFood = { ref: RefFood | null; hit: FoodHit | null };

/**
 * One list: every regional (Sovafit) row first, then the USDA rows, each group ranked by how well the name matches
 * (shared ranking rules). The regional rows are chosen and ranked WITHOUT the USDA rows, so the rows on screen neither
 * move nor leave when USDA answers (search steps, MJ 24 Dec); the USDA rows are still trimmed with the regional rows in
 * view (two words: a row matching one word goes when any row matches both).
 * A food already shown above (`shown`: the client's own foods) or listed twice (a local ref row and the USDA hit for the
 * same fdcId) appears once; the local row wins.
 */
export function mergeSearchResults(term: string, refHits: readonly RefFood[], hits: readonly FoodHit[], shown: readonly LoggableFood[]): MergedFood[] {
  const items: MergedFood[] = [...refHits.map((ref) => ({ ref, hit: null as FoodHit | null })), ...dropUsdaDuplicates([...refHits], [...hits]).map((hit) => ({ ref: null as RefFood | null, hit }))];
  const shownKeys = shown.flatMap((f) => searchRowKeys({ versionId: f.versionId, name: f.snapshot.name, brand: f.snapshot.brand }, true));
  const keys = (m: MergedFood) => (m.ref ? searchRowKeys({ versionId: m.ref.versionId, sourceId: m.ref.sourceId, name: m.ref.snapshot.name, brand: m.ref.snapshot.brand }, true) : searchRowKeys({ fdcId: m.hit!.fdcId, name: m.hit!.name, brand: m.hit!.brand }, true));
  const kept = dropShownDuplicates(items, keys, shownKeys);
  const pick = (m: MergedFood) => ({ name: m.ref?.snapshot.name ?? m.hit?.name ?? '', brand: m.ref?.snapshot.brand ?? m.hit?.brand, local: m.ref !== null, branded: m.hit?.brand != null });
  const local = rankSearchResults(term, kept.filter((m) => m.ref !== null), pick);
  const usda = rankSearchResults(term, kept, pick).filter((m) => m.ref === null);
  const rows = [...local, ...usda];
  if (foodTokens(term).length < 2) return rows;
  // Two words or more: every food holding all of them first, from either source; Sovafit before USDA within each part.
  // A Sovafit score of 1.5 or more means the database found every word (an alias counts); a part match never reaches it.
  const full = (m: MergedFood) => (m.ref !== null && m.ref.score >= 1.5) || matchesEveryWord(term, pick(m).name, pick(m).brand);
  return [...rows.filter(full), ...rows.filter((m) => !full(m))];
}

/** The last search's USDA rows that may stay while the next one loads: those still holding every word typed. */
export function keptHits(term: string, prev: FoodHit[] | null): FoodHit[] | null {
  return prev?.filter((h) => matchesEveryWord(term, h.name, h.brand)) ?? null;
}

/** The Sovafit search is cheap and starts this soon; USDA (a daily quota) waits as long as it did before. */
export const REF_DELAY_MS = 150;

/** `search`, started `holdMs` later, and not at all when the text was replaced meanwhile. */
export function heldSearch<T>(search: (q: string) => Promise<T[]>, holdMs: number, alive: () => boolean): (q: string) => Promise<T[]> {
  if (holdMs <= 0) return search;
  return (q) => new Promise<void>((done) => setTimeout(done, holdMs)).then(() => (alive() ? search(q) : []));
}

/** A search still waiting for USDA after this long shows its steps ("Your foods", "Sovafit foods", "Checking USDA foods"). */
export const SEARCH_STEPS_AFTER_MS = 1000;

/** The steps as drawn (2026-12-24-search-steps). A step is listed as done only when `searchStepsShown` says its search finished. */
export const SEARCH_STEPS = [
  { label: 'Your foods', done: true },
  { label: 'Sovafit foods', done: true },
  { label: 'Checking USDA foods', done: false },
] as const;
/** What VoiceOver and TalkBack read for the whole block. */
export const SEARCH_STEPS_LABEL = 'Your foods, done. Sovafit foods, done. Checking USDA foods.';
/** The tick and ring grow with the text, up to twice their 18 px (drawing 8, largest text). */
export const stepIconSize = (fontScale: number): number => Math.round(18 * Math.min(Math.max(fontScale, 1), 2));

/**
 * Whether the steps show in place of "Searching…". Every tick is a search that really finished, so they show only when
 * the person's own foods and the Sovafit foods are both in and USDA is the one thing still out. Never in the first second,
 * and never when the Sovafit search did not answer (`localFailed`): its tick would not be true.
 */
export function searchStepsShown(p: { waited: boolean; ownReady: boolean; localDone: boolean; localFailed?: boolean; usdaPending: boolean }): boolean {
  return p.waited && p.ownReady && p.localDone && !p.localFailed && p.usdaPending;
}

export type InlineFoodRow = { kind: 'used'; food: LoggableFood } | { kind: 'ref'; ref: RefFood } | { kind: 'hit'; hit: FoodHit };

/** Add a meal's inline food list: the client's own foods first (as given), then regional, then USDA / branded (ranked). */
export function inlineFoodRows(term: string, used: readonly LoggableFood[], refHits: readonly RefFood[], hits: readonly FoodHit[]): InlineFoodRow[] {
  const merged = mergeSearchResults(term, refHits, hits, used);
  const rows: InlineFoodRow[] = used.map((food) => ({ kind: 'used', food }));
  for (const m of merged) rows.push(m.ref ? { kind: 'ref', ref: m.ref } : { kind: 'hit', hit: m.hit! });
  return rows;
}

/** The numbers at the food's last serving and amount (what a saved row shows); null when that serving is gone. */
export function lastNutrients(food: LoggableFood): ReturnType<typeof nutrientsForServings> | null {
  const choice = food.last ? servingChoices(food.snapshot.servings).find((c) => c.label.toLowerCase() === food.last?.servingLabel.toLowerCase()) : undefined;
  return choice && food.last ? nutrientsForServings(food.snapshot, choice, food.last.quantity) : null;
}

/** A favorite's line under its name: the saved amount, then the numbers at that amount ("2 × 1 medium · 210 kcal · 2.6 P ..."). Null when its amount is not known or its serving is gone. */
export function favoriteMeta(food: LoggableFood): string | null {
  const n = lastNutrients(food);
  if (!n || !food.last) return null;
  return [amountLabel(food.last), compactMacroLine({ calories: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat })].filter(Boolean).join(' · ');
}
