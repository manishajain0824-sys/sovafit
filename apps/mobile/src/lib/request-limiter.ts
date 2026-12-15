// Keeps one phone from flooding the API: at most `max` requests in flight (the rest wait in order) and a real
// timeout that aborts the request. Pure and framework-free so it is unit tested; supabase.ts wires it in.
// Incident 15 Dec 2026: one phone's cold open made 100+ parallel requests and stacked more on every relaunch.

export interface Limiter {
  run<T>(task: () => Promise<T>, signal?: AbortSignal | null): Promise<T>;
  active(): number;
  queued(): number;
}

const abortError = (): Error => Object.assign(new Error('Request aborted'), { name: 'AbortError' });

/** First-in-first-out limiter. A task that throws, rejects or is aborted while queued always gives its slot back. */
export function createLimiter(max: number): Limiter {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    while (active < max && queue.length > 0) queue.shift()!();
  };

  return {
    run<T>(task: () => Promise<T>, signal?: AbortSignal | null): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        const onAbort = () => {
          const i = queue.indexOf(start);
          if (i >= 0) queue.splice(i, 1);
          reject(abortError());
        };
        function start() {
          signal?.removeEventListener('abort', onAbort);
          active++;
          let p: Promise<T>;
          try {
            p = Promise.resolve(task());
          } catch (e) {
            p = Promise.reject(e instanceof Error ? e : new Error(String(e)));
          }
          p.then(resolve, reject).finally(() => {
            active--;
            next();
          });
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        queue.push(start);
        next();
      });
    },
    active: () => active,
    queued: () => queue.length,
  };
}

/** One signal that aborts when any source does (AbortSignal.any is not in every Hermes build). */
export function mergeSignals(sources: Array<AbortSignal | null | undefined>): { signal: AbortSignal; cleanup: () => void } {
  const ctl = new AbortController();
  const subs: Array<[AbortSignal, () => void]> = [];
  for (const s of sources) {
    if (!s) continue;
    if (s.aborted) {
      ctl.abort();
      break;
    }
    const on = () => ctl.abort();
    s.addEventListener('abort', on, { once: true });
    subs.push([s, on]);
  }
  return { signal: ctl.signal, cleanup: () => subs.forEach(([s, on]) => s.removeEventListener('abort', on)) };
}

/** Storage uploads (slow by nature, big bodies) and the realtime REST helper are exempt from the cap and timeout. */
export function shouldLimit(url: string): boolean {
  return !/\/(storage|realtime)\/v1\//.test(url);
}

export interface LimitedFetchOptions {
  max: number;
  timeoutMs: number;
}

export function createLimitedFetch(base: typeof fetch, { max, timeoutMs }: LimitedFetchOptions): typeof fetch {
  const limiter = createLimiter(max);
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!shouldLimit(url)) return base(input, init);
    const callerSignal = init?.signal ?? undefined;
    return limiter.run(() => {
      // The timeout starts when the request starts, not while it waits in the queue.
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), timeoutMs);
      const merged = mergeSignals([callerSignal, timeout.signal]);
      return base(input, { ...init, signal: merged.signal }).finally(() => {
        clearTimeout(timer);
        merged.cleanup();
      });
    }, callerSignal);
  });
}
