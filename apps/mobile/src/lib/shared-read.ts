// Small helpers that stop the same read being made several times in one app open (incident 15 Dec 2026).

export interface SharedRead<T> {
  /** The value for `key`: the read already in flight or done within the ttl, else a new read. A failure is never kept. */
  get(key: string, read: () => Promise<T>): Promise<T>;
  invalidate(key: string): void;
  clear(): void;
}

export function createSharedRead<T>(ttlMs: number, now: () => number = Date.now): SharedRead<T> {
  const entries = new Map<string, { at: number; promise: Promise<T> }>();
  return {
    get(key, read) {
      const hit = entries.get(key);
      if (hit && now() - hit.at < ttlMs) return hit.promise;
      const entry = { at: now(), promise: read() };
      entries.set(key, entry);
      // Only this entry is dropped on failure (a newer one may have replaced it).
      entry.promise.catch(() => {
        if (entries.get(key) === entry) entries.delete(key);
      });
      return entry.promise;
    },
    invalidate: (key) => void entries.delete(key),
    clear: () => entries.clear(),
  };
}

/** "Did this just run?": lets a second trigger (the channel joining) skip a reload the screen's focus just did. */
export function createRecentGuard(windowMs: number, now: () => number = Date.now) {
  let last = -Infinity;
  return {
    mark: () => {
      last = now();
    },
    /** Call when the run failed: the next trigger must run, not be skipped. */
    reset: () => {
      last = -Infinity;
    },
    recentlyRan: () => now() - last < windowMs,
  };
}
