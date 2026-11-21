/**
 * Where to go after the two-step pages: the coach page the visitor was heading to, if it is a plain path on this site,
 * else /home. Never another site, never back into the sign-in or two-step pages.
 */
export function coachNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.length > 512) return '/home';
  try {
    const base = 'http://caltracker.invalid';
    const url = new URL(next, base);
    if (url.origin !== base) return '/home';
    if (/^\/(security|auth|sign-in|forgot-password|invite|not-a-coach)(\/|$)/.test(url.pathname)) return '/home';
    return `${url.pathname}${url.search}`;
  } catch {
    return '/home';
  }
}
