// The Supabase gateway (Kong) now and then answers one request with a 502 "An invalid response was received from the
// upstream server" (its pooled connection to the database API was closed under it), or a 503/504. Seen in CI's local
// stack (flakes.log, Dec 2026), where a whole screen then failed on one read; the hosted gateway can do the same.
// A read is safe to send again, so the server's client retries a GET or HEAD once. Writes (POST, PATCH, DELETE) are
// never retried: the first one may have been applied.

const TRANSIENT = new Set([502, 503, 504]);
const READ = new Set(['GET', 'HEAD']);
export const RETRY_DELAY_MS = 150;

const methodOf = (input: RequestInfo | URL, init?: RequestInit) =>
  (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `fetchImpl`, with one retry of a read after a gateway error (502/503/504) or a dropped connection. */
export function retryingFetch(fetchImpl: typeof fetch, delayMs = RETRY_DELAY_MS): typeof fetch {
  return async (input, init) => {
    if (!READ.has(methodOf(input, init))) return fetchImpl(input, init);
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    try {
      const res = await fetchImpl(input, init);
      if (!TRANSIENT.has(res.status) || signal?.aborted) return res;
      // Free the failed answer's connection before asking again.
      await res.body?.cancel().catch(() => undefined);
    } catch (e) {
      // An abort is the caller's choice, not a dropped connection.
      if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) throw e;
    }
    await wait(delayMs);
    // The second try must differ from the first: Next memoizes identical GET/HEAD fetches during a render (same URL,
    // method and headers), and would hand back the cached 502. postgrest-js marks its own retries the same way.
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Retry-Count', '1');
    return fetchImpl(input, { ...init, headers });
  };
}
