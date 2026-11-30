/**
 * True when a state-changing request (a form POST) came from this site: the browser's Origin header names the host the
 * request was sent to, and Sec-Fetch-Site (when sent) doesn't say cross-site. A missing or "null" Origin is refused.
 */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? new URL(request.url).host;
  return originHost === host;
}
