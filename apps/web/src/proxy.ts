import { NextResponse, type NextRequest } from 'next/server';
import { legacySiteRedirect } from '@caltracker/shared';
import { updateSession } from '@/lib/supabase/middleware';

/** Public pages that need no session (the iPhone app links them): the proxy lets them through untouched. */
const NO_SESSION_PATHS = new Set(['/privacy', '/terms']);

/**
 * How long a browser may remember the old-address redirect. Short on purpose: if this release ever had to be rolled
 * back, a browser that cached it forever would be stuck. A 301 still tells search engines the move is permanent.
 */
export const LEGACY_REDIRECT_CACHE = 'public, max-age=3600';

// Next 16 renamed the `middleware` file convention to `proxy`.
export async function proxy(request: NextRequest) {
  // The site lives at the root domain (SITE_URL in @caltracker/shared). The old address (staging.sovafit.app) points at
  // this same Worker and answers every page with a permanent redirect there, same path and query, so emails already
  // sent, bookmarks and older iPhone builds keep working.
  const target = legacySiteRedirect(request.nextUrl.href);
  if (target) {
    const res = NextResponse.redirect(target, 301);
    res.headers.set('Cache-Control', LEGACY_REDIRECT_CACHE);
    return res;
  }
  if (NO_SESSION_PATHS.has(request.nextUrl.pathname)) return NextResponse.next();
  return updateSession(request);
}

export const config = {
  // The tab and home-screen icons must load without a session (they're requested on the sign-in page). /privacy and
  // /terms go through the proxy (so the old address redirects them too) but skip the session (NO_SESSION_PATHS).
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|icon1.png|icon2.png|apple-icon.png).*)'],
};
