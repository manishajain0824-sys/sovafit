import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

const ROOT_HOST = 'sovafit.app';
const STAGING_HOST = 'staging.sovafit.app';

// Next 16 renamed the `middleware` file convention to `proxy`.
/** Apple's universal-links file: served on every host (staging and the apex) with no session check and no redirect. */
export const AASA_PATH = '/.well-known/apple-app-site-association';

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
  return updateSession(request);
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
