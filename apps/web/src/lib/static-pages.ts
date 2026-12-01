// Pages built once at build time and served by worker.ts straight from the Worker's static files, without loading the
// Next.js server. The Workers free plan allows 10 ms of CPU per request; a rendered page costs about 20 ms warm and
// over 100 ms on the first request in a fresh Worker (the Next.js server bundle is loaded then), so a burst of visits
// gets refused with Cloudflare error 1102. A page from here costs about 1 ms.
//
// Only pages that are the same for everyone qualify (`export const dynamic = 'force-static'`, no session, no request
// data). Pure (no Next.js imports): worker.ts and the tests share it. scripts/static-pages.mjs writes the files at the
// end of `cf:build`; a missing file means "not served here", and the request goes to Next.js as before.

import { decideSite, siteEnv } from '@/lib/marketing/gate';
import { THEME_COOKIE, WEB_DEFAULT_APPEARANCE, appearanceFromCookie, themeChrome } from '@/lib/theme';

/** The paths served from the build. Keep in step with STATIC_PAGES in scripts/static-pages.mjs (a test checks). */
export const STATIC_PAGES: readonly string[] = ['/privacy', '/terms'];

/** Where scripts/static-pages.mjs writes them. Files under cdn-cgi/ are reachable only through the ASSETS binding. */
export const STATIC_PAGES_DIR = 'cdn-cgi/_sovafit_static';

/** One built page, as scripts/static-pages.mjs writes it. */
export type StaticPage = { html: string; headers: [string, string][] };

/** What Next.js sends with these pages today (they were dynamic): never cached, the same Vary. */
export const STATIC_PAGE_HEADERS: [string, string][] = [
  ['Content-Type', 'text/html; charset=utf-8'],
  ['Cache-Control', 'private, no-cache, no-store, max-age=0, must-revalidate'],
  ['Vary', 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch'],
];

/**
 * The asset that answers this request, or null when Next.js must (as before). Only a plain page load qualifies: a
 * GET or HEAD for one of STATIC_PAGES with no client-side navigation (rsc, _rsc), server action or skew-protection
 * marker (x-deployment-id, dpl), on a host where proxy.ts would serve the page without a session. That is every
 * host except the root domain for someone previewing the public site, which shows the site's own legal pages.
 */
export function staticPageAsset(request: Request, env: Record<string, unknown>): string | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  if (!STATIC_PAGES.includes(url.pathname)) return null;
  const h = request.headers;
  if (h.has('rsc') || h.has('next-router-prefetch') || h.has('next-action') || h.has('x-deployment-id')) return null;
  if (url.searchParams.has('_rsc') || url.searchParams.has('dpl')) return null;
  const site = decideSite(
    {
      hostname: h.get('host')?.replace(/:\d+$/, '') || url.hostname,
      pathname: url.pathname,
      search: url.searchParams,
      previewCookie: cookieValue(h.get('cookie'), 'sovafit_site_preview'),
    },
    siteEnv(stringVars(env)),
  );
  if (site.kind !== 'not-site' && site.kind !== 'legacy-legal') return null;
  return `${STATIC_PAGES_DIR}${url.pathname}.json`;
}

/** The built page's HTML with this browser's saved appearance, as the root layout writes it; null if it can't be. */
export function withAppearance(html: string, cookieHeader: string | null): string | null {
  const appearance = appearanceFromCookie(cookieValue(cookieHeader, THEME_COOKIE));
  if (appearance === WEB_DEFAULT_APPEARANCE) return html;
  const htmlFrom = `<html lang="en" data-theme="${WEB_DEFAULT_APPEARANCE}"`;
  const metaFrom = chromeMeta(WEB_DEFAULT_APPEARANCE);
  if (!html.includes(htmlFrom) || !html.includes(metaFrom)) return null;
  return html.replace(htmlFrom, `<html lang="en" data-theme="${appearance}"`).replace(metaFrom, chromeMeta(appearance));
}

/** The <meta> tags Next.js writes for themeChrome (root layout's generateViewport). */
export function chromeMeta(appearance: Parameters<typeof themeChrome>[0]): string {
  const { colorScheme, themeColor } = themeChrome(appearance);
  const colors = typeof themeColor === 'string'
    ? `<meta name="theme-color" content="${themeColor}"/>`
    : themeColor.map((c) => `<meta name="theme-color" media="${c.media}" content="${c.color}"/>`).join('');
  return `${colors}<meta name="color-scheme" content="${colorScheme}"/>`;
}

/** The full response for a built page (HEAD: no body). */
export function staticPageResponse(page: StaticPage, request: Request): Response | null {
  const html = withAppearance(page.html, request.headers.get('cookie'));
  if (html === null) return null;
  const headers = new Headers(STATIC_PAGE_HEADERS);
  for (const [k, v] of page.headers) headers.set(k, v);
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

function cookieValue(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

function stringVars(env: Record<string, unknown>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') out[k] = v;
  return out;
}
