import { isAnswer } from './function-answer';

// Tells a dropped connection (try again later) from an answer the server gave (refused, bad request).
// "fetch failed: The network connection was lost." and "Could not connect to the server." are what this React Native's
// fetch reports on iOS when a connection drops or is refused (seen on the simulator, build 18).
const NETWORK =
  /network request failed|failed to fetch|fetch failed|network ?error|load failed|timed? ?out|internet connection|network connection was lost|could not connect to the server|AbortError|TimeoutError/i;

/** The same list for a caller that has only the error's words (log-sync.ts), so a new wording is added in one place. */
export const isNetworkWording = (text: string): boolean => NETWORK.test(text);

/**
 * True when the failure is the connection (no signal), not an answer from the server. Handles the shapes the app sees:
 * PostgREST errors ({ message: 'TypeError: Network request failed', code: '' }), storage-js errors
 * (StorageUnknownError with the same message and no status), and plain TypeErrors from fetch.
 */
export function isNetworkFailure(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const x = e as { name?: unknown; message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown };
  // An error that carries a database code or an HTTP status is an answer from the server.
  if (typeof x.code === 'string' && x.code !== '') return false;
  if (typeof x.status === 'number' && x.status > 0) return false;
  if (typeof x.statusCode === 'string' && x.statusCode !== '') return false;
  return NETWORK.test(`${String(x.name)}: ${String(x.message)}`) || x.status === 0;
}

// Only wording that says the connection itself failed (no timeout wording: a timeout does not say the request never arrived).
const NO_SIGNAL =
  /network request failed|failed to fetch|fetch failed|network ?error|load failed|internet connection|network connection was lost|could not connect to the server/i;

/**
 * For wording only: true when the request truly did not reach the server (device offline, connection refused or lost).
 * The 20 s timeout, a read the app held or dropped (code ABORT_ERR; postgrest-js adds the "aborted" hint), AbortError,
 * TimeoutError and a plain-text gateway page are NOT sure, so the screen says "Couldn't load / save" instead of
 * "No signal". What is retried or queued still uses isNetworkFailure.
 */
export function isNoSignal(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const x = e as { name?: unknown; message?: unknown; hint?: unknown; cause?: unknown; context?: unknown };
  for (const inner of [x.cause, x.context]) {
    if (typeof inner === 'object' && inner !== null && (inner as { code?: unknown }).code === 'ABORT_ERR') return false;
  }
  if (typeof x.hint === 'string' && /aborted/i.test(x.hint)) return false;
  const name = String(x.name);
  const message = String(x.message);
  if (name === 'AbortError' || name === 'TimeoutError' || /timed? ?out|time-out/i.test(message)) return false;
  if (isNetworkFailure(e)) {
    // A fetch error reads "TypeError: …" or is an Error object; a bare text body from a gateway is an answer.
    return NO_SIGNAL.test(message) && (e instanceof Error || /^\w*Error: /.test(message));
  }
  // supabase-js reports a dropped function call as FunctionsFetchError with the fetch error in `context` (an answer there means it did arrive).
  return isNoSignal(x.cause) || (!isAnswer(x.context) && isNoSignal(x.context));
}

/**
 * Like isNetworkFailure, also looking one level into `cause`: the read helpers (workouts-api `failed`) replace the
 * server's error with plain words for the screen and keep the original there. Used to tell "no signal" (show the saved
 * copy with the Offline pill) from any other failure (show the error).
 */
export function isOfflineError(e: unknown): boolean {
  if (isNetworkFailure(e)) return true;
  const cause = typeof e === 'object' && e !== null ? (e as { cause?: unknown }).cause : undefined;
  return isNetworkFailure(cause);
}

/** A PostgREST answer about the request's shape (PGRST2xx: an embed or column it can't resolve), not the data. */
export function isPostgrestShapeError(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^PGRST2\d\d$/.test(code);
}

/**
 * True for an HTTP 401 answer (PostgREST `status`, storage `status` / `statusCode`). With a sign-in that could not be
 * refreshed, supabase-js sends only the public key and the database answers 401 (42501 or PGRST301). That is not a
 * refusal of this item: queues treat it like no signal (keep it, retry later). A real refusal is 403.
 */
export function isSignedOutAnswer(status: unknown): boolean {
  return status === 401 || status === '401';
}

/**
 * A refused photo upload that is really a lost sign-in. Storage never answers 401: every refusal is HTTP 400 with
 * statusCode '403'. With no sign-in (public key only) the message is the same row-level-security line as a real
 * refusal, so only the session tells them apart; an expired or broken token says so in the message.
 * True: the photo waits and is retried. False: today's behaviour.
 */
export function isStorageSignedOut(e: unknown, hasSession: boolean): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const x = e as { statusCode?: unknown; message?: unknown };
  if (x.statusCode !== '403') return false;
  return !hasSession || /"exp" claim|jwt expired|JWS/i.test(String(x.message));
}
