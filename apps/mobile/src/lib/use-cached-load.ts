import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { currentScreen, track } from './analytics/client';
import { answeredFresh, answeredOffline, firstState, savedCopy, type LoadState } from './cached-load-logic';

const SLOW_SCREEN_MS = 2000;

export type CachedLoad<T> = {
  /** Null until the saved copy or the server answered. */
  data: T | null;
  /** 'loading' before any answer; 'offline' when the server couldn't be reached (the saved copy, if any, is shown). */
  status: 'loading' | 'ready' | 'offline';
  /** True while a load started by `refreshKey` (pull to refresh) is running, for the spinner. */
  refreshing: boolean;
  /** The `refreshKey` the load that gave this `status` started with; null before any answer. */
  answeredFor: number | null;
  /** The `refreshKey` the load that gave `data` its last server copy started with; null while it is only the saved copy. */
  freshFor: number | null;
};

/**
 * One Today card's data: the copy saved on the phone first (so the card shows at once and without signal), then the
 * server's. Reloads each time the screen comes into view and when `refreshKey` changes (pull to refresh). `key`
 * names whose data it is: when it changes (another user, another community) the old data is dropped. A null key
 * means there is nothing to load yet.
 */
export function useCachedLoad<T>(
  key: string | null,
  readCache: () => Promise<T | null>,
  fetchFresh: () => Promise<T>,
  refreshKey: number,
): CachedLoad<T> {
  const [state, setState] = useState<LoadState<T>>(() => firstState<T>(key));
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const fns = useRef({ readCache, fetchFresh, refreshKey });
  useEffect(() => {
    fns.current = { readCache, fetchFresh, refreshKey };
  });

  const load = useCallback(async () => {
    if (key === null) return;
    const ticket = ++latest.current;
    // Which refresh this load belongs to: a caller waiting for a load that started after something can tell (useProgressFacts).
    const startedFor = fns.current.refreshKey;
    const startedAt = Date.now();
    let reported = false;
    // Something on screen (a saved copy or fresh data) after more than 2 s counts as a slow screen.
    const shown = () => {
      if (reported) return;
      reported = true;
      const ms = Date.now() - startedAt;
      if (ms > SLOW_SCREEN_MS) track('slow_screen', { screen: currentScreen(), ms });
    };
    const cached = await fns.current.readCache().catch(() => null);
    if (ticket !== latest.current) return;
    if (cached !== null) shown();
    if (cached !== null) setState((s) => savedCopy(s, key, cached));
    try {
      const fresh = await fns.current.fetchFresh();
      if (ticket !== latest.current) return;
      shown();
      setState(answeredFresh(key, fresh, startedFor));
    } catch {
      if (ticket !== latest.current) return;
      setState((s) => answeredOffline(s, key, cached, startedFor));
    }
  }, [key]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => {
    if (refreshKey === 0) return;
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [refreshKey, load]);

  return state.key === key
    ? { data: state.data, status: state.status, refreshing, answeredFor: state.answeredFor, freshFor: state.freshFor }
    : { data: null, status: 'loading', refreshing, answeredFor: null, freshFor: null };
}
