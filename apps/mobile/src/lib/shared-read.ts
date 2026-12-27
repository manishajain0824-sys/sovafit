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

/**
 * "Something may have been missed" (a Realtime channel joined) while a read may be running. That read asked the
 * server before the join, so a change landing in between is in neither: the join is not skipped, one catch-up read
 * follows the running read. With none running, the caller reads now.
 */
export function createCatchUp() {
  let running = 0;
  let owed = false;
  return {
    /** A read is starting. */
    started: () => {
      running += 1;
    },
    /** A join. True: read now. False: a read is running and one catch-up will follow it (see ended). */
    joined: (): boolean => {
      if (running === 0) return true;
      owed = true;
      return false;
    },
    /** A read ended, well or not. True when a catch-up is owed and no other read is running: run it now, once. */
    ended: (): boolean => {
      running = Math.max(0, running - 1);
      if (running > 0 || !owed) return false;
      owed = false;
      return true;
    },
  };
}

/**
 * What a channel join does with a load gate (backoff.ts) and a catch-up: read now; or, while a read runs, let one
 * catch-up follow it; or, during the wait after a failed read, remember the join and read once when that wait ends
 * (it used to be forgotten: nothing read what the join may have missed until the next return to the app). Never a
 * loop: when the remembered read fails too, nothing more is tried by itself.
 */
export function createJoinRead({
  catchUp,
  gate,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: {
  catchUp: { joined: () => boolean };
  gate: { allow: (o: { afterFailureOnly: boolean }) => boolean; waitMs: () => number };
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}) {
  let timer: unknown = null;
  const covered = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const joined = (read: () => void) => {
    covered();
    // A read is running: one catch-up follows it (createCatchUp).
    if (!catchUp.joined()) return;
    if (gate.allow({ afterFailureOnly: true })) read();
    // Refused: asked again when the wait ends (a newer failure may have made it longer by then).
    else
      timer = setTimer(() => {
        timer = null;
        joined(read);
      }, gate.waitMs());
  };
  return {
    /** The channel joined (or rejoined after a drop). */
    joined,
    /** A read succeeded after the join, or the chat is gone: nothing is owed. */
    covered,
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
