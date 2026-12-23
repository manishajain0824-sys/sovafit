// Runs the Add food ref search (search_ref_foods) one call at a time per screen. Overlapping calls from one person queue up
// on the server's per-user rate-limit row lock and run into its 8 s timeout, and cancelling a client request does not
// reliably stop the Postgres statement, so we do not pile calls up. While one runs, only the newest wanted search is kept;
// when it finishes that search runs (unless it is the same text AND context, e.g. saved regions, as the one that just
// answered). A search that is still out after `slowMs` no longer holds the newest one up: the newest starts beside it
// (two in flight at most). An older answer never replaces a newer one. Pure, no React.

export class SearchDropped extends Error {
  constructor() {
    super('search dropped');
  }
}

/** A search still out after this long lets the newest search start beside it. */
export const SLOW_SEARCH_MS = 3000;

type Waiter<T> = { alive: () => boolean; resolve: (v: T) => void; reject: (e: unknown) => void };
type Job<T, C> = { q: string; ctx: C; key: string; waiters: Waiter<T>[] };
type Flight<T, C> = Job<T, C> & { seq: number; startedAt: number };

/** `ctxKey` turns the context (saved regions) into a string: the same text with a different context is a different search. */
export function createOneAtATime<T, C = undefined>(run: (q: string, ctx: C) => Promise<T>, ctxKey: (ctx: C) => string = () => '', slowMs: number = SLOW_SEARCH_MS) {
  const inflight: Flight<T, C>[] = [];
  let pending: Job<T, C> | null = null;
  let seq = 0;
  let delivered = 0; // seq of the newest search whose answer was handed out

  const canStart = () => inflight.length === 0 || (inflight.length < 2 && Date.now() - Math.min(...inflight.map((f) => f.startedAt)) >= slowMs);

  function startPending() {
    if (!pending) return;
    const job: Job<T, C> = pending;
    const live = job.waiters.filter((w) => w.alive());
    for (const w of job.waiters) if (!live.includes(w)) w.reject(new SearchDropped()); // caller left: nothing to run for it
    pending = null;
    if (live.length === 0) return;
    if (!canStart()) {
      pending = { ...job, waiters: live };
      // Not slow enough yet (a timer fired early): try again when the oldest search turns slow. At the cap, finish() starts it.
      if (inflight.length < 2) setTimeout(startPending, Math.max(1, slowMs - (Date.now() - Math.min(...inflight.map((x) => x.startedAt)))));
      return;
    }
    const f: Flight<T, C> = { ...job, waiters: live, seq: ++seq, startedAt: Date.now() };
    inflight.push(f);
    setTimeout(startPending, slowMs); // lets the newest search start if this one hangs
    void run(f.q, f.ctx).then(
      (v) => finish(f, true, v),
      (e: unknown) => finish(f, false, e),
    );
  }

  function finish(f: Flight<T, C>, ok: boolean, v: unknown) {
    inflight.splice(inflight.indexOf(f), 1);
    if (f.seq < delivered) {
      // a newer search already answered: this older answer is dropped
      for (const w of f.waiters) w.reject(new SearchDropped());
    } else {
      delivered = Math.max(delivered, f.seq);
      for (const w of f.waiters) {
        if (ok) w.resolve(v as T);
        else w.reject(v);
      }
      if (ok && pending && pending.key === f.key) {
        // same text and context as the answer just given: no need to ask again
        for (const w of pending.waiters) {
          if (w.alive()) w.resolve(v as T);
          else w.reject(new SearchDropped());
        }
        pending = null;
      }
    }
    startPending();
  }

  return {
    /** Resolves with the answer for `q` (or for a newer search that replaced it while waiting); rejects with SearchDropped when it is dropped or a newer answer was already given. */
    search(q: string, alive: () => boolean, ctx?: C): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const w: Waiter<T> = { alive, resolve, reject };
        const c = ctx as C;
        const key = `${ctxKey(c)}\u0000${q}`;
        pending = { q, ctx: c, key, waiters: [...(pending?.waiters ?? []), w] }; // the newest search replaces the waiting one
        if (canStart()) startPending();
      });
    },
  };
}
