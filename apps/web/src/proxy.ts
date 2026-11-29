import { NextResponse, type NextRequest } from 'next/server';
import { COACH_HOST, CSP_HEADER, LEGACY_SITE_HOST, REPORTING_ENDPOINTS, buildCsp, makeNonce } from '@caltracker/shared';
import { updateSession } from '@/lib/supabase/middleware';

const ROOT_HOST = 'sovafit.app';
// coach.sovafit.app (COACH_HOST, packages/shared/src/invites/universal-links.ts) is the coach site. The old address,
// staging.sovafit.app (LEGACY_SITE_HOST), sends every page there permanently, except the invite pages (below).

/** Apple's universal-links file: served on every host (staging, coach and the apex) with no session check and no redirect. */
export const AASA_PATH = '/.well-known/apple-app-site-association';

/**
 * What staging.sovafit.app keeps serving itself. Besides the universal-links file and the matcher's public files (the
 * email logo, privacy, terms, icons: the proxy never runs for them), invite pages stay instead of redirecting: invite emails sent before the cut-over link to
 * staging.sovafit.app/invite/<token>, and iPhone builds before 18 only claim staging and the apex. iOS never opens an
 * app for a link that redirects to another host, and a cached 301 would keep doing so, so the page is served right there
 * (its "Open in Sovafit" goes through the apex, which every build claims).
 */
export function servedOnLegacyHost(pathname: string): boolean {
  return pathname.startsWith('/invite/');
}

/** "sovafit.app." is the same host as "sovafit.app". */
function hostOf(request: NextRequest): string {
  return request.nextUrl.hostname.replace(/\.$/, '').toLowerCase();
}

function redirectToCoach(request: NextRequest, status: 301 | 307 | 308): NextResponse {
  const url = request.nextUrl.clone();
  url.protocol = 'https:';
  url.hostname = COACH_HOST;
  url.port = '';
  return NextResponse.redirect(url, status);
}

// Next 16 renamed the `middleware` file convention to `proxy`.
export async function proxy(request: NextRequest) {
  // Also left out of the matcher below; this keeps the apex from redirecting it should the matcher ever change.
  if (request.nextUrl.pathname === AASA_PATH) return NextResponse.next();
  const host = hostOf(request);
  // The old coach address: permanent, same path and query. GET/HEAD get a 301 (cached by browsers and search engines);
  // anything else a 308 (keeps the method). A form posted from a tab left open on staging does not carry its session:
  // cookies are per host, so the coach signs in again on coach.sovafit.app.
  if (host === LEGACY_SITE_HOST && !servedOnLegacyHost(request.nextUrl.pathname)) {
    return redirectToCoach(request, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
  }
  // Until go-live the root domain only serves the public privacy policy and terms (left out of the matcher below), so the
  // app's links work. Every other root-domain page goes to the coach site, where sign-in lives. Remove at go-live.
  if (host === ROOT_HOST) {
    // Temporary (307, not cached): browsers must not remember it, or they would keep going here after go-live.
    const res = redirectToCoach(request, 307);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  // A fresh nonce per page: Next.js reads it from the request's CSP header and puts it on its own scripts.
  const nonce = makeNonce();
  const csp = buildCsp({
    nonce,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    posthogHost: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
    youtube: true,
    dev: process.env.NODE_ENV === 'development',
  });
  request.headers.set('x-nonce', nonce);
  request.headers.set(CSP_HEADER, csp);
  const response = await updateSession(request);
  response.headers.set(CSP_HEADER, csp);
  response.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
  return response;
}

export const config = {
  // The tab and home-screen icons must load without a session (they're requested on the sign-in page), and so must the
  // public privacy policy and terms. Those two are left out by exact path (`$`), so /privacy-x or /terms/x still need one.
  // So are the images our emails load (public/email/, e.g. the logo; packages/shared/src/email/brand.ts): a mail
  // client never has a session. And so must Apple's universal-links file: Apple fetches it without a session and
  // follows no redirect, so it is never sent to sign-in or to another host (app/.well-known/…/route.ts).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|icon1.png|icon2.png|apple-icon.png|email/|privacy$|terms$|.well-known/apple-app-site-association$).*)',
  ],
};
