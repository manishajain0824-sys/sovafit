import { NextResponse, type NextRequest } from 'next/server';
import { CSP_HEADER, REPORTING_ENDPOINTS, buildCsp, makeNonce } from '@caltracker/shared';
import { updateSession } from '@/lib/supabase/middleware';

const ROOT_HOST = 'sovafit.app';
const STAGING_HOST = 'staging.sovafit.app';
// coach.sovafit.app (COACH_HOST, packages/shared/src/invites/universal-links.ts), the future coach site, needs no case
// of its own: like staging, every host other than the apex goes straight to the session check. The apex keeps
// redirecting to staging until the cut-over.

/** Apple's universal-links file: served on every host (staging, coach and the apex) with no session check and no redirect. */
export const AASA_PATH = '/.well-known/apple-app-site-association';

// Next 16 renamed the `middleware` file convention to `proxy`.
export async function proxy(request: NextRequest) {
  // Also left out of the matcher below; this keeps the apex from redirecting it should the matcher ever change.
  if (request.nextUrl.pathname === AASA_PATH) return NextResponse.next();
  // Until go-live the root domain only serves the public privacy policy and terms (left out of the matcher below), so the
  // app's links work. Every other root-domain page goes to the staging site, where sign-in lives. Remove at go-live.
  // A trailing dot ("sovafit.app.") is the same host, so it is matched too.
  if (request.nextUrl.hostname.replace(/\.$/, '') === ROOT_HOST) {
    const url = request.nextUrl.clone();
    url.protocol = 'https:';
    url.hostname = STAGING_HOST;
    url.port = '';
    // Temporary (307, not cached): browsers must not remember it, or they would keep going to staging after go-live.
    const res = NextResponse.redirect(url, 307);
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
  // follows no redirect, so it is never sent to sign-in or to the staging host (app/.well-known/…/route.ts).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|icon1.png|icon2.png|apple-icon.png|email/|privacy$|terms$|.well-known/apple-app-site-association$).*)',
  ],
};
