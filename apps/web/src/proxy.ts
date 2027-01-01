import { NextResponse, type NextRequest } from 'next/server';
import { COACH_HOST, CSP_HEADER, LEGACY_SITE_HOST, REPORTING_ENDPOINTS, buildCsp, makeNonce } from '@caltracker/shared';
import { updateSession } from '@/lib/supabase/middleware';
import {
  LEGACY_LEGAL_PATHS,
  SITE_HOST,
  legalTextLive,
  PREVIEW_COOKIE,
  PREVIEW_MAX_AGE_SECONDS,
  decideSite,
  isSiteInternalPath,
  siteEnv,
} from '@/lib/marketing/gate';

// The root domain (sovafit.app) is the public site (publicSite below, lib/marketing/gate.ts); while it is hidden it
// sends every page to the coach site, as before. coach.sovafit.app (COACH_HOST, packages/shared/src/invites/universal-links.ts) is the coach site. The old address,
// staging.sovafit.app (LEGACY_SITE_HOST), sends every page there permanently, except the invite pages (below).

/** Apple's universal-links file: served on every host (staging, coach and the apex) with no session check and no redirect. */
export const AASA_PATH = '/.well-known/apple-app-site-association';

/** Android's App Links file (app/.well-known/assetlinks.json): the same rules as AASA_PATH, on every host. */
export const ASSETLINKS_PATH = '/.well-known/assetlinks.json';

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

/** A fresh nonce-based CSP for a page (report-only), on the request (Next.js reads its nonce from there) and response. */
function pageCsp(request: NextRequest, razorpay = false): string {
  const nonce = makeNonce();
  const csp = buildCsp({
    nonce,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    posthogHost: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
    youtube: true,
    razorpay,
    dev: process.env.NODE_ENV === 'development',
  });
  request.headers.set('x-nonce', nonce);
  request.headers.set(CSP_HEADER, csp);
  return csp;
}

/**
 * The public site on the root domain (lib/marketing/gate.ts): its pages, the preview cookie, and, while it is hidden,
 * today's behaviour. Null: not the root domain.
 */
function publicSite(request: NextRequest): NextResponse | null {
  const env = siteEnv();
  const site = decideSite(
    {
      // The Host header (what Cloudflare routed on); `next dev` rewrites nextUrl's host to localhost.
      hostname: request.headers.get('host')?.replace(/:\d+$/, '') || request.nextUrl.hostname,
      pathname: request.nextUrl.pathname,
      search: request.nextUrl.searchParams,
      previewCookie: request.cookies.get(PREVIEW_COOKIE)?.value,
    },
    env,
  );
  switch (site.kind) {
    case 'not-site':
      return null;
    case 'robots':
      // Answered here (no page): every other root-domain path keeps its own behaviour.
      return new NextResponse(site.body, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
      });
    case 'legacy-legal':
      // The existing privacy policy and terms, served as before the site existed: no session, no redirect.
      return NextResponse.next();
    case 'coach': {
      // Temporary (307, not cached): browsers must not remember it, or they would keep going here after go-live.
      const res = redirectToCoach(request, 307);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }
    case 'preview-on':
    case 'preview-off': {
      // Same address without the token, so it doesn't stay in the address bar, history or a shared link. Built from the
      // Host header, so the browser stays on the host it asked for.
      const origin = `${request.nextUrl.protocol}//${request.headers.get('host') ?? request.nextUrl.host}`;
      const res = NextResponse.redirect(new URL(site.location, origin), 303);
      res.headers.set('Cache-Control', 'no-store');
      res.headers.set('X-Robots-Tag', 'noindex, nofollow');
      if (site.kind === 'preview-on' && env.previewToken) {
        res.cookies.set(PREVIEW_COOKIE, env.previewToken, {
          httpOnly: true,
          secure: request.nextUrl.protocol === 'https:',
          sameSite: 'lax',
          path: '/',
          maxAge: PREVIEW_MAX_AGE_SECONDS,
        });
      } else {
        res.cookies.delete(PREVIEW_COOKIE);
      }
      return res;
    }
    case 'render': {
      const csp = pageCsp(request);
      const res = NextResponse.rewrite(new URL(site.rewrite + request.nextUrl.search, request.url), { request: { headers: request.headers } });
      res.headers.set(CSP_HEADER, csp);
      res.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
      if (site.noindex) {
        res.headers.set('X-Robots-Tag', 'noindex, nofollow');
        // A previewer's page must not be cached anywhere and shown to someone without the cookie.
        res.headers.set('Cache-Control', 'private, no-store');
      }
      return res;
    }
  }
}

// Next 16 renamed the `middleware` file convention to `proxy`.
export async function proxy(request: NextRequest) {
  // Also left out of the matcher below; this keeps the apex from redirecting it should the matcher ever change.
  if (request.nextUrl.pathname === AASA_PATH || request.nextUrl.pathname === ASSETLINKS_PATH) return NextResponse.next();
  // The public site's own folder is reachable only through the rewrite above, on the root domain.
  if (isSiteInternalPath(request.nextUrl.pathname)) return new NextResponse('Not found', { status: 404 });
  const site = publicSite(request);
  if (site) return site;
  // The public privacy policy and terms need no session on any host (they used to be left out of the matcher; the
  // root domain's preview now needs the proxy to see them).
  if (LEGACY_LEGAL_PATHS.includes(request.nextUrl.pathname)) {
    // Once the site is public with its final legal text, only sovafit.app serves it: any other host would show a second
    // version of the same policy, so it sends people there.
    if (legalTextLive() && siteEnv().isPublic && hostOf(request) !== SITE_HOST) {
      const url = new URL(`https://${SITE_HOST}${request.nextUrl.pathname}${request.nextUrl.search}`);
      const res = NextResponse.redirect(url, 307);
      res.headers.set('Cache-Control', 'no-store');
      return res;
    }
    return NextResponse.next();
  }
  const host = hostOf(request);
  // The old coach address: permanent, same path and query. GET/HEAD get a 301 (cached by browsers and search engines);
  // anything else a 308 (keeps the method). A form posted from a tab left open on staging does not carry its session:
  // cookies are per host, so the coach signs in again on coach.sovafit.app.
  if (host === LEGACY_SITE_HOST && !servedOnLegacyHost(request.nextUrl.pathname)) {
    return redirectToCoach(request, request.method === 'GET' || request.method === 'HEAD' ? 301 : 308);
  }
  // A fresh nonce per page: Next.js reads it from the request's CSP header and puts it on its own scripts.
  const csp = pageCsp(request, true); // the signed-in coach site only (Razorpay Checkout); the public site never gets it
  const response = await updateSession(request);
  response.headers.set(CSP_HEADER, csp);
  response.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
  return response;
}

export const config = {
  // The tab and home-screen icons and the web app manifest (app/manifest.ts, public/app-icons/) must load without a
  // session (they're requested on the sign-in page). So are the
  // images our emails load (public/email/, e.g. the logo; packages/shared/src/email/brand.ts): a mail client never has
  // a session. So are the public site's photos and stickers (public/site/), and the coach pages' own pictures
  // (public/art/, e.g. Home's silk: a plain static file, no proxy work). And so must Apple's universal-links file and
  // Android's assetlinks.json: Apple and Google fetch them without a session and follow no redirect, so they are never
  // sent to sign-in or to another host (app/.well-known/…/route.ts). The public privacy policy and terms do run the proxy (the root domain's preview
  // shows the site's versions), which serves them without a session by exact path (LEGACY_LEGAL_PATHS).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|icon1.png|icon2.png|apple-icon.png|email/|site/|art/|app-icons/|manifest.webmanifest$|.well-known/apple-app-site-association$|.well-known/assetlinks.json$).*)',
  ],
};
