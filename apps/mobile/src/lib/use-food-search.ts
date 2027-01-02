import { useEffect, useRef, useState } from 'react';
import { foodErrorMessage, orderRefFoods, type FoodHit, type RefFood } from '@caltracker/shared';
import { FoodCallError, searchFoods, searchRefFoods } from '@/lib/food-items-api';
import { createRefSearchGate, regionsKey, runLocalFirstSearch, heldSearch, keptHits, REF_DELAY_MS, searchFailureLine, searchStepsShown, usdaState, SEARCH_FAILED, SEARCH_STEPS_AFTER_MS } from '@/lib/food-search-flow';

/** A search still loading after this long says so (the server gives up after 8 s). */
const SLOW_AFTER_MS = 3000;
const SEARCH_BUSY = 'Lots of people searching. Try again in a minute.';
const SEARCH_SLOW = 'The food database is slow. Try again.';
export const searchErrorText = (e: unknown) => {
  if (e instanceof FoodCallError && !e.noSignal) {
    if (e.code === 'food_search_busy' || e.code === '429') return SEARCH_BUSY;
    if (e.code === 'upstream_unavailable' || e.code === '502' || e.code === '504') return SEARCH_SLOW;
  }
  const m = foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal);
  return m.startsWith("Couldn't save") ? SEARCH_FAILED : m;
};

/**
 * Local-first food search shared by Add food and Add a meal: regional rows first, USDA appended when it answers, a debounce,
 * cached results (in searchFoods), min 2 characters, error and slow states. `delays` are the debounce before the search
 * starts once the saved regions are known / not yet known.
 */
export function useFoodSearch(term: string, regions: readonly string[] | null | undefined, delays: { known: number; unknown: number }) {
  const searching = term.length >= 2;
  // Only one regional search runs at a time per screen (overlapping ones queue on the server and time out); see one-at-a-time.ts.
  const refGate = useRef(createRefSearchGate((q, r) => searchRefFoods(q, r).then(orderRefFoods))).current;
  const [refHits, setRefHits] = useState<RefFood[] | null>(null);
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tick, setTick] = useState(0);
  // True from the start of a search until USDA answers; the previous rows stay on screen meanwhile (no flicker while typing).
  const [usdaPending, setUsdaPending] = useState(false);
  // True until THIS search's regional foods are in (`refHits` may still hold the previous search's rows meanwhile).
  const [localPending, setLocalPending] = useState(false);
  // True when THIS search's Sovafit lookup failed or timed out: no steps, and "nothing found" is never said.
  const [localFailed, setLocalFailed] = useState(false);
  // True once this search has been out for SEARCH_STEPS_AFTER_MS: from then on its steps may show.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setSearchError(null);
    setSlow(false);
    setWaited(false);
    setLocalFailed(false);
    if (!searching) {
      setRefHits(null);
      setHits(null);
      setUsdaPending(false);
      setLocalPending(false);
      return;
    }
    setUsdaPending(true);
    setLocalPending(true);
    let alive = true;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    let stepsTimer: ReturnType<typeof setTimeout> | undefined;
    // USDA is never waited for: the regional rows show as soon as they answer, USDA rows join them when they arrive.
    const wait = regions === undefined ? delays.unknown : delays.known;
    const first = regions === undefined ? wait : Math.min(REF_DELAY_MS, wait);
    const t = setTimeout(() => {
      slowTimer = setTimeout(() => alive && setSlow(true), SLOW_AFTER_MS);
      stepsTimer = setTimeout(() => alive && setWaited(true), SEARCH_STEPS_AFTER_MS);
      void runLocalFirstSearch(
        term,
        { ref: (q) => refGate.search(q, () => alive, regions), usda: heldSearch(searchFoods, wait - first, () => alive) },
        {
          onLocal: (foods, answered) => {
            setLocalFailed(!answered);
            setRefHits(foods);
            // Old USDA rows stay while USDA is out, but only those still holding every word: never the old word's foods.
            setHits((prev) => keptHits(term, prev));
            setLocalPending(false);
          },
          onUsda: (h) => {
            setHits(h);
            setUsdaPending(false);
          },
          onUsdaError: (e) => {
            setHits([]);
            setSearchError(searchErrorText(e));
            setUsdaPending(false);
          },
          alive: () => alive,
        },
      );
    }, first);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(slowTimer);
      clearTimeout(stepsTimer);
    };
    // `regions` is read through its joined key so a refocus does not re-search (USDA quota).
  }, [term, searching, tick, regionsKey(regions)]);
  const retry = () => setTick((n) => n + 1);
  const phase = (localCount: number, usdaCount: number) => usdaState({ localDone: refHits !== null, usdaDone: hits !== null && !usdaPending, usdaError: searchError !== null, localCount, usdaCount, localFailed });
  /** Whether the steps show now. `ownReady`: the screen's own lists (favorites, recent, my foods) have been read. */
  const steps = (ownReady: boolean) => searchStepsShown({ waited, ownReady, localDone: !localPending, localFailed, usdaPending: usdaPending && searchError === null });
  /** The line beside Retry in the 'error' state. `rowsShown`: any food row is on screen (own, Sovafit or USDA). */
  const failureLine = (rowsShown: boolean) => searchFailureLine({ localFailed, rowsShown, usdaError: searchError });
  return { searching, refHits, hits, searchError, slow, retry, phase, steps, failureLine, localFailed };
}
