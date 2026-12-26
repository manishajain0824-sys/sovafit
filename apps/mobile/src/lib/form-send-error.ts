// Which server answers to a queued form operation are final (drop it) and which may pass (keep it and retry).
// Losing a health answer is worse than retrying, so only an answer that definitely says "no, to this one" is a
// refusal; timeouts, 5xx, 408, 429, a lost or expired sign-in (HTTP 401, whatever the code), connection / pool errors
// and anything unknown are temporary. The queue retries those with its own backoff (form-queue.ts).

/** Database / PostgREST codes that say the server rejected this operation for good. */
function refusalCode(code: string): boolean {
  if (code === '42501') return true; // no permission (RLS), including a form already submitted
  if (code.startsWith('23')) return true; // check / foreign key / unique / not null violation
  if (code.startsWith('22')) return true; // value the column cannot hold
  if (code === 'PGRST116') return true; // no such row
  return false;
}

const refusalStatus = (s: number) => s === 400 || s === 403 || s === 404 || s === 409 || s === 410 || s === 422;

/**
 * `httpStatus` is the response's own status. 401 is never a refusal: when the sign-in could not be refreshed the
 * request goes out signed out, and the database answers "no permission" (42501) to nobody in particular; the same
 * code with 403 is a real, signed-in refusal. Only database codes refuse: a gateway page (403 / 404 without a code)
 * says nothing about this answer.
 */
export function isDefiniteRefusal(error: { code?: unknown; message?: unknown }, httpStatus?: number): boolean {
  if (httpStatus === 401) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (refusalCode(code)) return true;
  // The database passes an HTTP status through as PT<status> (PT429 is the rate limit / paused marker).
  const pt = /^PT(\d{3})$/.exec(code);
  return pt !== null && refusalStatus(Number(pt[1]));
}
