/**
 * Where to go after the two-step pages: the coach page the visitor was heading to, if it is a plain path on this site,
 * else /home. Never another site, never back into the sign-in or two-step pages.
 */
export function coachNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.length > 512) return '/home';
  try {
    const base = 'http://caltracker.invalid';
    const url = new URL(next, base);
    // The parser tidies the path (dots, backslashes), so it is checked again as it will be used.
    if (url.origin !== base || url.pathname.startsWith('//')) return '/home';
    if (/^\/(security|auth|sign-in|forgot-password|invite|not-a-coach)(\/|$)/.test(url.pathname)) return '/home';
    return `${url.pathname}${url.search}`;
  } catch {
    return '/home';
  }
}

/** /sign-in, coming back to the page (path and query) the visitor asked for; Home needs no telling. */
export function signInPath(next: string): string {
  const to = coachNextPath(next);
  return to === '/home' || to === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(to)}`;
}
