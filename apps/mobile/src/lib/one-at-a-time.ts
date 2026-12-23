// Runs the Add food ref search (search_ref_foods) one call at a time per screen. Overlapping calls from one person queue up
// on the server's per-user rate-limit row lock and run into its 8 s timeout, and cancelling a client request does not
// reliably stop the Postgres statement, so we never have two in flight. While one runs, only the newest wanted text is
// kept; when it finishes that text runs (unless it is the text that just ran). Pure, no React.

export class SearchDropped extends Error {
  constructor() {
    super('search dropped');
  }
}

type Waiter<T> = { alive: () => boolean; resolve: (v: T) => void; reject: (e: unknown) => void };
type Job<T> = { q: string; waiters: Waiter<T>[] };

export function createOneAtATime<T>(run: (q: string) => Promise<T>) {
  let running = false;
  let pending: Job<T> | null = null;

  async function drain(first: Job<T>) {
    running = true;
    let job: Job<T> | null = first;
    while (job) {
      const q: string = job.q;
      const waiters: Waiter<T>[] = job.waiters;
      let ok = true;
      let value: T | undefined;
      let error: unknown;
      try {
        value = await run(q);
      } catch (e) {
        ok = false;
        error = e;
      }
      for (const w of waiters) {
        if (ok) w.resolve(value as T);
        else w.reject(error);
      }
      let next: Job<T> | null = pending;
      pending = null;
      if (next) {
        const live = next.waiters.filter((w) => w.alive());
        for (const w of next.waiters) if (!live.includes(w)) w.reject(new SearchDropped()); // caller left: nothing to run for it
        if (live.length === 0) next = null;
        else if (next.q === q && ok) {
          for (const w of live) w.resolve(value as T); // same text as the one that just answered
          next = null;
        } else next = { q: next.q, waiters: live };
      }
      job = next;
    }
    running = false;
  }

  return {
    /** Resolves with the answer for `q` (or for a newer text that replaced it while waiting); rejects with SearchDropped when `alive()` is false before it could start. */
    search(q: string, alive: () => boolean): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const w: Waiter<T> = { alive, resolve, reject };
        if (!running) void drain({ q, waiters: [w] });
        else if (pending) pending = { q, waiters: [...pending.waiters, w] }; // newest text replaces the waiting one
        else pending = { q, waiters: [w] };
      });
    },
  };
}
