// What useCachedLoad keeps, and how each answer changes it. Pure (no React), so the order of answers is unit tested
// (after-upload.test.ts).

export type LoadState<T> = {
  /** Whose data it is (another user, another community: the old data is dropped). */
  key: string | null;
  /** Null until the saved copy or the server answered. */
  data: T | null;
  /** 'loading' before any answer; 'offline' when the server couldn't be reached (the saved copy, if any, is shown). */
  status: 'loading' | 'ready' | 'offline';
  /** The `refreshKey` the load that gave this `status` started with; null before any answer. */
  answeredFor: number | null;
  /** The `refreshKey` the load that gave `data` its last server copy started with; null while it is only the saved copy. */
  freshFor: number | null;
};

export const firstState = <T>(key: string | null): LoadState<T> => ({ key, data: null, status: 'loading', answeredFor: null, freshFor: null });

/** The copy saved on the phone, shown until the server answers; never over data already on screen for the same key. */
export function savedCopy<T>(s: LoadState<T>, key: string, cached: T): LoadState<T> {
  return s.key === key && s.data !== null ? s : { ...firstState<T>(key), data: cached };
}

/** The server answered a load that started with `startedFor`. */
export function answeredFresh<T>(key: string, fresh: T, startedFor: number): LoadState<T> {
  return { key, data: fresh, status: 'ready', answeredFor: startedFor, freshFor: startedFor };
}

/** The server couldn't be reached: what is on screen stays (for another key, that key's saved copy). */
export function answeredOffline<T>(s: LoadState<T>, key: string, cached: T | null, startedFor: number): LoadState<T> {
  const same = s.key === key;
  return { key, data: same ? s.data : cached, status: 'offline', answeredFor: startedFor, freshFor: same ? s.freshFor : null };
}
