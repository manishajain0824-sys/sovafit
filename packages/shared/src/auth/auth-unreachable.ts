/**
 * Did a Supabase Auth call fail without an answer about the session: a dropped connection, a server or gateway error, a
 * reply that isn't Supabase's, or too many requests? Then nobody knows whether the visitor is signed in. A page must
 * stay shut and offer to try again; it must not call that "signed out". Anything else (no session, a session that ended,
 * a refused token) is a clear answer: false.
 *
 * `error` is the error of getClaims, getUser or getSession (@supabase/auth-js), read by its name and status so that both
 * websites, the proxy and the browser share one rule without this package needing the library.
 */
export function authUnreachable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, status } = error as { name?: unknown; status?: unknown };
  if (name === 'AuthRetryableFetchError' || name === 'AuthUnknownError') return true;
  return typeof status === 'number' && (status === 429 || status >= 500);
}
