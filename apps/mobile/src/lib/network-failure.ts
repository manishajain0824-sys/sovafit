// Tells a dropped connection (try again later) from an answer the server gave (refused, bad request).
// "fetch failed: The network connection was lost." and "Could not connect to the server." are what this React Native's
// fetch reports on iOS when a connection drops or is refused (seen on the simulator, build 18).
const NETWORK =
  /network request failed|failed to fetch|fetch failed|network ?error|load failed|timed? ?out|internet connection|network connection was lost|could not connect to the server|AbortError|TimeoutError/i;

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
