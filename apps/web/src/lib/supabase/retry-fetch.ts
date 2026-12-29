// The Supabase gateway (Kong) now and then answers one request with a 502 "An invalid response was received from the
// upstream server" (its pooled connection to the database API was closed under it), or a 503/504. Seen in CI's local
// stack (flakes.log, Dec 2026), where a whole screen then failed on one read; the hosted gateway can do the same.
// A read is safe to send again, so both clients (server.ts, client.ts) retry a GET or HEAD once. Writes (POST, PATCH, DELETE) are
// never retried: the first one may have been applied.
// postgrest-js repeats a GET itself after a 503, a 520 or a dropped connection (up to three more times, each marked
// X-Retry-Count). The two never stack: we never repeat one of its repeats, and after a 502 or 504 our repeat is the last
// send, whatever it gets back. (Measured before this rule: with mixed answers one read went out 8 times.)
const TRANSIENT = new Set([502, 503, 504]);
/** What postgrest-js doesn't repeat itself. A 503 or a dropped connection it sends up to three more times on its own. */
const ONLY_OURS = new Set([502, 504]);
/** A second answer the library would start its own round of repeats on (its RETRYABLE_STATUS_CODES). */
const LIBRARY_REPEATS = new Set([503, 520]);
const READ = new Set(['GET', 'HEAD']);
/** The mark on a repeat: ours, and the library's on each of its own. */
const RETRY_MARK = 'X-Retry-Count';
export const RETRY_DELAY_MS = 150;
/** A database function's read goes by GET with up to this many ids: about 4,000 characters of web address. */
export const MAX_IDS_IN_ADDRESS = 100;

/** The database API (/rest/v1/…): every answer belongs to the person whose token asked for it. */
const isDatabaseRead = (input: RequestInfo | URL) =>
  new URL(input instanceof Request ? input.url : input, 'http://localhost').pathname.startsWith('/rest/v1/');

const methodOf = (input: RequestInfo | URL, init?: RequestInit) =>
  (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isAbort = (e: unknown, signal?: AbortSignal | null) => !!signal?.aborted || (e instanceof Error && e.name === 'AbortError');
/** The first answer again, from its status, headers and the text read from it (its own body is used up). */
function sameAnswer(first: Response, text: string): Response {
  const headers = new Headers(first.headers);
  // The text is already unpacked, so these two would no longer be true.
  headers.delete('content-encoding');
  headers.delete('content-length');
  return new Response(text, { status: first.status, statusText: first.statusText, headers });
}

/**
 * `fetchImpl`, with one retry of a read after a gateway error (502/503/504) or a dropped connection. A database read is
 * marked `no-store`: neither the browser nor Next may keep its answer, so nobody can be shown another person's.
 * `leaveToLibrary` (the browser): only a 502 or 504 is retried here; a 503 or a dropped connection is the library's own.
 * A request that already carries the library's X-Retry-Count is never repeated. After a 502 or 504 the repeat is the
 * last send: if it gets a 503, a 520 or no answer, the first answer is handed back, so the library starts no round of
 * its own on top.
 */
export function retryingFetch(fetchImpl: typeof fetch, delayMs = RETRY_DELAY_MS, { leaveToLibrary = false } = {}): typeof fetch {
  const again = leaveToLibrary ? ONLY_OURS : TRANSIENT;
  return async (input, given) => {
    if (!READ.has(methodOf(input, given))) return fetchImpl(input, given);
    const init: RequestInit | undefined = isDatabaseRead(input) ? { ...given, cache: 'no-store' } : given;
    const sent = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    // One of the library's own repeats: never repeated again by us.
    if (sent.has(RETRY_MARK)) return fetchImpl(input, init);
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    /** The first answer, kept when it was a 502 or 504: handed back if the repeat fails too. */
    let first: { res: Response; text: string } | null = null;
    try {
      const res = await fetchImpl(input, init);
      if (!again.has(res.status) || signal?.aborted) return res;
      // Read to the end what may be handed back, then free the failed answer's connection before asking again.
      if (ONLY_OURS.has(res.status)) first = { res, text: await res.text().catch(() => '') };
      await res.body?.cancel().catch(() => undefined);
    } catch (e) {
      // An abort is the caller's choice, not a dropped connection.
      if (leaveToLibrary || isAbort(e, signal)) throw e;
    }
    await wait(delayMs);
    // The second try must differ from the first: Next memoizes identical GET/HEAD fetches during a render (same URL,
    // method and headers), and would hand back the cached 502. postgrest-js marks its own retries the same way.
    sent.set(RETRY_MARK, '1');
    if (!first) return fetchImpl(input, { ...init, headers: sent });
    try {
      const second = await fetchImpl(input, { ...init, headers: sent });
      if (!LIBRARY_REPEATS.has(second.status)) return second;
      await second.body?.cancel().catch(() => undefined);
    } catch (e) {
      if (isAbort(e, signal)) throw e;
    }
    return sameAnswer(first.res, first.text);
  };
}

/** Renewing the session: POST /auth/v1/token?grant_type=refresh_token. */
const isRefresh = (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  return url.pathname.endsWith('/auth/v1/token') && url.searchParams.get('grant_type') === 'refresh_token';
};

const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * `fetchImpl`, for the browser: "too many requests" (429) or a refusal that isn't Supabase's own (no JSON) to renewing
 * the session is handed on as a 503. The library deletes the session after any 4xx there, though nobody said it ended;
 * after a 503 it tries again for a while and keeps it. Supabase's own refusals, and every other request, stay as they are.
 */
export function refreshKeepsSession(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const res = await fetchImpl(input, init);
    if (res.status < 400 || res.status >= 500 || !isRefresh(input)) return res;
    const text = await res.text().catch(() => '');
    if (res.status !== 429 && isJson(text)) return sameAnswer(res, text);
    return new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } });
  };
}
