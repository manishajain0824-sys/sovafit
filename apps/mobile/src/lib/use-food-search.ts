import { useEffect, useRef, useState } from 'react';
import { foodErrorMessage, orderRefFoods, type FoodHit, type RefFood } from '@caltracker/shared';
import { FoodCallError, searchFoods, searchRefFoods } from '@/lib/food-items-api';
import { createOneAtATime } from '@/lib/one-at-a-time';
import { regionsKey, runLocalFirstSearch, usdaState } from '@/lib/food-search-flow';

/** A search still loading after this long says so (the server gives up after 8 s). */
const SLOW_AFTER_MS = 3000;
const SEARCH_FAILED = "Couldn't search foods. Please try again.";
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
  const regionsRef = useRef(regions);
  regionsRef.current = regions;
  const refGate = useRef(createOneAtATime((q: string) => searchRefFoods(q, regionsRef.current ?? null).then(orderRefFoods))).current;
  const [refHits, setRefHits] = useState<RefFood[] | null>(null);
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tick, setTick] = useState(0);
  // True from the start of a search until USDA answers; the previous rows stay on screen meanwhile (no flicker while typing).
  const [usdaPending, setUsdaPending] = useState(false);
  useEffect(() => {
    setSearchError(null);
    setSlow(false);
    if (!searching) {
      setRefHits(null);
      setHits(null);
      setUsdaPending(false);
      return;
    }
    setUsdaPending(true);
    let alive = true;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    // USDA is never waited for: the regional rows show as soon as they answer, USDA rows are added below when they arrive.
    const t = setTimeout(() => {
      slowTimer = setTimeout(() => alive && setSlow(true), SLOW_AFTER_MS);
      void runLocalFirstSearch(
        term,
        { ref: (q) => refGate.search(q, () => alive), usda: searchFoods },
        {
          onLocal: setRefHits,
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
    }, regions === undefined ? delays.unknown : delays.known);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(slowTimer);
    };
    // `regions` is read through its joined key so a refocus does not re-search (USDA quota).
  }, [term, searching, tick, regionsKey(regions)]);
  const retry = () => setTick((n) => n + 1);
  const phase = (localCount: number, usdaCount: number) => usdaState({ localDone: refHits !== null, usdaDone: hits !== null && !usdaPending, usdaError: searchError !== null, localCount, usdaCount });
  return { searching, refHits, hits, searchError, slow, retry, phase };
}
