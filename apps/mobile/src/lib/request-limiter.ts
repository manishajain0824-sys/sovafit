// Keeps one phone from flooding the API: at most `max` requests in flight (the rest wait in order) and a real
// timeout that aborts the request. Pure and framework-free so it is unit tested; supabase.ts wires it in.
// Incident 15 Dec 2026: one phone's cold open made 100+ parallel requests and stacked more on every relaunch.

import { createBreaker, isAuthUrl, isFoodSearchUrl, isServerBusyStatus, requestKind, type BreakerOptions } from './request-breaker';

export type RequestKind = 'read' | 'write';

export interface RunOptions {
  /** Writes start before queued reads. Default 'read'. */
  kind?: RequestKind;
}

export interface Limiter {
  run<T>(task: () => Promise<T>, signal?: AbortSignal | null, opts?: RunOptions): Promise<T>;
  /** Rejects every queued READ (writes stay). Used when the app goes to the background. */
  dropQueuedReads(): number;
  active(): number;
  queued(): number;
}

export interface LimiterOptions {
  /** At most this many waiting tasks; a new read over the cap drops the oldest queued read. Default: no cap. */
  maxQueue?: number;
  /** The error a dropped queued read fails with. Default: an offline-shaped network error. */
  droppedError?: () => Error;
}

const abortError = (): Error => Object.assign(new Error('Request aborted'), { name: 'AbortError' });

/**
 * Looks like an offline failure to every screen (message "TypeError: Network request failed") and carries
 * code ABORT_ERR so postgrest-js does not retry it three more times.
 */
export const networkError = (cause?: unknown): Error =>
  Object.assign(new TypeError('Network request failed'), { code: 'ABORT_ERR', cause });

interface Entry {
  start: () => void;
  kind: RequestKind;
  fail: (e: Error) => void;
}

/**
 * First-in-first-out limiter, writes ahead of reads. A task that throws, rejects or is aborted while queued always
 * gives its slot back.
 */
export function createLimiter(max: number, { maxQueue = Infinity, droppedError = () => networkError() }: LimiterOptions = {}): Limiter {
  let active = 0;
  const queue: Entry[] = [];

  const next = () => {
    while (active < max && queue.length > 0) queue.shift()!.start();
  };
  const remove = (e: Entry) => {
    const i = queue.indexOf(e);
    if (i >= 0) queue.splice(i, 1);
    return i >= 0;
  };

  return {
    run<T>(task: () => Promise<T>, signal?: AbortSignal | null, opts?: RunOptions): Promise<T> {
      const kind = opts?.kind ?? 'read';
      return new Promise<T>((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        const entry: Entry = { start, kind, fail: reject };
        const onAbort = () => {
          if (remove(entry)) reject(abortError());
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
        if (kind === 'write') {
          const firstRead = queue.findIndex((q) => q.kind === 'read');
          queue.splice(firstRead < 0 ? queue.length : firstRead, 0, entry);
        } else {
          if (active >= max && queue.length >= maxQueue) {
            const oldest = queue.find((q) => q.kind === 'read');
            if (oldest) {
              remove(oldest);
              oldest.fail(droppedError());
            }
          }
          queue.push(entry);
        }
        next();
      });
    },
    dropQueuedReads() {
      const reads = queue.filter((q) => q.kind === 'read');
      reads.forEach((r) => {
        remove(r);
        r.fail(droppedError());
      });
      return reads.length;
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

export interface GuardedFetchOptions {
  max: number;
  timeoutMs: number;
  /** Separate lane for /auth/v1/ (token refresh, sign-in). Default 2. */
  authMax?: number;
  /** Waiting tasks beyond this drop the oldest queued read. Default 60. */
  maxQueue?: number;
  breaker?: BreakerOptions;
  /** Sent on every request as x-client-info (see buildId). */
  buildId?: string;
}

export interface GuardedFetch {
  fetch: typeof fetch;
  /** App went to the background: queued reads are for screens nobody is looking at. */
  dropQueuedReads: () => number;
  breakerOpen: () => boolean;
  /** Sign-out or user switch: nothing queued or held for the previous user carries over. */
  reset: () => void;
}

function withBuildId(input: RequestInfo | URL, init: RequestInit | undefined, id: string | undefined): RequestInit | undefined {
  if (!id) return init;
  const source = init?.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined);
  const headers = new Headers(source);
  const prev = headers.get('x-client-info');
  headers.set('x-client-info', prev ? `${prev} ${id}` : id);
  return { ...init, headers };
}

export function createGuardedFetch(base: typeof fetch, opts: GuardedFetchOptions): GuardedFetch {
  const { max, timeoutMs, authMax = 2, maxQueue = 60, buildId: id } = opts;
  const main = createLimiter(max, { maxQueue });
  const auth = createLimiter(authMax);
  const breaker = createBreaker(opts.breaker);
  // food-search (USDA behind an edge function) gets its own small brake: its failures say nothing about our database.
  const foodBreaker = createBreaker(opts.breaker);

  const fetchFn = ((input: RequestInfo | URL, rawInit?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const init = withBuildId(input, rawInit, id);
    if (!shouldLimit(url)) return base(input, init);
    const callerSignal = init?.signal ?? undefined;
    const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : undefined);
    const food = isFoodSearchUrl(url);
    const counts = !isAuthUrl(url);
    const kind = requestKind(method, url);
    // Whichever brake this request answers to; food-search is held whatever its method.
    const brake = food ? foodBreaker : breaker;
    const held = counts && (kind === 'read' || food);
    return (counts ? main : auth).run(
      async () => {
        // Held reads fail at once, as if offline: the screen shows its saved copy and the Offline pill.
        let probe = false;
        if (held) {
          const d = brake.check();
          if (d === 'hold') throw networkError();
          probe = d === 'probe';
        }
        // The timeout starts when the request starts, not while it waits in the queue.
        const timeout = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          timeout.abort();
        }, timeoutMs);
        const merged = mergeSignals([callerSignal, timeout.signal]);
        try {
          const res = await base(input, { ...init, signal: merged.signal });
          if (counts) {
            // Every 5xx means the server is struggling; anything below 500 shows it answers.
            if (isServerBusyStatus(res.status) || res.status >= 500) brake.failure();
            else brake.success();
          }
          return res;
        } catch (e) {
          if (timedOut) {
            if (counts) brake.failure();
            // Whatever name this JS engine gives an abort, the library must not retry it: ABORT_ERR says so.
            throw networkError(e);
          }
          if (probe) {
            // A probe the caller cancelled says nothing about the server; any other failure re-opens the breaker.
            if (callerSignal?.aborted) brake.releaseProbe();
            else brake.failure();
          }
          throw e;
        } finally {
          clearTimeout(timer);
          merged.cleanup();
        }
      },
      callerSignal,
      { kind },
    );
  }) as typeof fetch;

  return { fetch: fetchFn, dropQueuedReads: () => main.dropQueuedReads(), breakerOpen: () => breaker.isOpen(),
    reset: () => {
      main.dropQueuedReads();
      breaker.success();
      foodBreaker.success();
    },
  };
}

export interface LimitedFetchOptions {
  max: number;
  timeoutMs: number;
}

export function createLimitedFetch(base: typeof fetch, { max, timeoutMs }: LimitedFetchOptions): typeof fetch {
  return createGuardedFetch(base, { max, timeoutMs }).fetch;
}

