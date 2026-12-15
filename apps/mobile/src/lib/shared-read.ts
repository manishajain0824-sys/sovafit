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
  let skipped = false;
  return {
    /** A run is starting (a new run forgets any earlier skipped call). */
    mark: () => {
      last = now();
      skipped = false;
    },
    /** True when a recent run makes this trigger redundant; that skipped call is remembered for reset(). */
    recentlyRan: () => {
      const recent = now() - last < windowMs;
      if (recent) skipped = true;
      return recent;
    },
    /** The run succeeded: dedupe stays for the window, but nothing is owed to a skipped call. */
    succeeded: () => {
      skipped = false;
    },
    /**
     * The run failed: the next trigger must run. Returns true when a trigger was skipped while it was running, so
     * the caller runs once now (a new run clears the flag, so a second failure does not loop).
     */
    reset: () => {
      const owed = skipped;
      last = -Infinity;
      skipped = false;
      return owed;
    },
  };
}
