// The Supabase gateway (Kong) now and then answers one request with a 502 "An invalid response was received from the
// upstream server" (its pooled connection to the database API was closed under it), or a 503/504. Seen in CI's local
// stack (flakes.log, Dec 2026), where a whole screen then failed on one read; the hosted gateway can do the same.
// A read is safe to send again, so both clients (server.ts, client.ts) retry a GET or HEAD once. Writes (POST, PATCH, DELETE) are
// never retried: the first one may have been applied.

const TRANSIENT = new Set([502, 503, 504]);
/** What postgrest-js doesn't repeat itself. A 503 or a dropped connection it sends up to three more times on its own. */
const ONLY_OURS = new Set([502, 504]);
const READ = new Set(['GET', 'HEAD']);
export const RETRY_DELAY_MS = 150;
/** A database function's read goes by GET with up to this many ids: about 4,000 characters of web address. */
export const MAX_IDS_IN_ADDRESS = 100;

/** The database API (/rest/v1/…): every answer belongs to the person whose token asked for it. */
const isDatabaseRead = (input: RequestInfo | URL) =>
  new URL(input instanceof Request ? input.url : input, 'http://localhost').pathname.startsWith('/rest/v1/');

const methodOf = (input: RequestInfo | URL, init?: RequestInit) =>
  (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `fetchImpl`, with one retry of a read after a gateway error (502/503/504) or a dropped connection. A database read is
 * marked `no-store`: neither the browser nor Next may keep its answer, so nobody can be shown another person's.
 * `leaveToLibrary` (the browser): only a 502 or 504 is retried here, so our retry and postgrest-js's own never multiply.
 */
export function retryingFetch(fetchImpl: typeof fetch, delayMs = RETRY_DELAY_MS, { leaveToLibrary = false } = {}): typeof fetch {
  const again = leaveToLibrary ? ONLY_OURS : TRANSIENT;
  return async (input, given) => {
    if (!READ.has(methodOf(input, given))) return fetchImpl(input, given);
    const init: RequestInit | undefined = isDatabaseRead(input) ? { ...given, cache: 'no-store' } : given;
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    try {
      const res = await fetchImpl(input, init);
      if (!again.has(res.status) || signal?.aborted) return res;
      // Free the failed answer's connection before asking again.
      await res.body?.cancel().catch(() => undefined);
    } catch (e) {
      // An abort is the caller's choice, not a dropped connection.
      if (leaveToLibrary || signal?.aborted || (e instanceof Error && e.name === 'AbortError')) throw e;
    }
    await wait(delayMs);
    // The second try must differ from the first: Next memoizes identical GET/HEAD fetches during a render (same URL,
    // method and headers), and would hand back the cached 502. postgrest-js marks its own retries the same way.
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Retry-Count', '1');
    return fetchImpl(input, { ...init, headers });
  };
}
