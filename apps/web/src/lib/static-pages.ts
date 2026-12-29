// Pages built once at build time and served by worker.ts straight from the Worker's static files, without loading the
// Next.js server. The Workers free plan allows 10 ms of CPU per request; a rendered page costs about 20 ms warm and
// over 100 ms on the first request in a fresh Worker (the Next.js server bundle is loaded then), so a burst of visits
// gets refused with Cloudflare error 1102. A page from here costs about 1 ms.
//
// Only pages that are the same for everyone qualify (`export const dynamic = 'force-static'`, no session, no request
// data). Pure (no Next.js imports): worker.ts and the tests share it. scripts/static-pages.mjs writes the files at the
// end of `cf:build`; a missing file means "not served here", and the request goes to Next.js as before.

import { CLIENT_SHELL_PATH, clientShellRoute } from '@/lib/client-shell-paths';
import { LOG_SHELL_PATH, logShellRoute } from '@/lib/log-shell-paths';
import { signInPath } from '@/lib/coach-security/next-path';
import { SITE_HOST, decideSite, legalTextLive, siteEnv } from '@/lib/marketing/gate';
import { DARK_LOOK_ATTRIBUTE, DARK_LOOK_COOKIE, DARK_LOOK_ON, darkLookOnFromCookie } from '@/lib/dark-refresh';
import { LOOK_ATTRIBUTE, LOOK_COOKIE, LOOK_ON, lookOnFromCookie } from '@/lib/light-refresh';
import { THEME_COOKIE, WEB_DEFAULT_APPEARANCE, appearanceFromCookie, themeChrome } from '@/lib/theme';

/** The paths served from the build. Keep in step with STATIC_PAGES in scripts/static-pages.mjs (a test checks). */
export const STATIC_PAGES: readonly string[] = ['/privacy', '/terms'];

/**
 * Pages that stay dynamic in Next.js but whose signed-out, no-query render is the same for everyone except the CSP
 * nonce: scripts/static-pages.mjs renders each once at build time (`next start`, no cookies) and keeps the HTML and
 * headers with the nonce swapped for NONCE_PLACEHOLDER; worker.ts puts a fresh nonce back on every request. (These
 * copies carry the nonce on their scripts as Next.js intends; Next.js on the Worker currently leaves it off.) Anyone
 * with a Supabase session cookie, a query (?error, ?next, ?welcome), or on the root domain or the old host goes to
 * Next.js and the proxy as before (session refresh, redirects, notices). Keep in step with the script (a test checks).
 */
export const SNAPSHOT_PAGES: readonly string[] = ['/sign-in', '/forgot-password'];
export const NONCE_PLACEHOLDER = '__SOVAFIT_CSP_NONCE__';
/** The old coach address (LEGACY_SITE_HOST): proxy.ts redirects everything there to the coach site. */
const LEGACY_HOST = 'staging.sovafit.app';

/**
 * Signed-in coach pages built as an empty shell (app/(coach-shell): no session, no data, `force-static`): the page
 * loads, then the browser checks the session (lib/coach-gate) and reads its data with the coach's own token, which the
 * database's row-level security and two-step check (coach_secure_sessions) limit. Keep in step with SHELL_PAGES in
 * scripts/static-pages.mjs (a test checks).
 */
export const SHELL_PAGES: readonly string[] = ['/activity', '/home', '/schedule', '/plans', '/plans/present', CLIENT_SHELL_PATH, LOG_SHELL_PATH];

/**
 * The shell page for an address: itself for a SHELL_PAGES path, the client page's one shell for /clients/<id> and its
 * tabs (lib/client-shell-paths.ts), the log page's one shell for /clients/<id>/logs/<id> (lib/log-shell-paths.ts), else
 * null.
 */
export function shellPathOf(pathname: string): string | null {
  if (SHELL_PAGES.includes(pathname)) return pathname;
  if (clientShellRoute(pathname)) return CLIENT_SHELL_PATH;
  return logShellRoute(pathname) ? LOG_SHELL_PATH : null;
}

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
  const legal = STATIC_PAGES.includes(url.pathname);
  const snapshot = SNAPSHOT_PAGES.includes(url.pathname);
  if (!legal && !snapshot) return null;
  const h = request.headers;
  if (h.has('rsc') || h.has('next-router-prefetch') || h.has('next-action') || h.has('x-deployment-id')) return null;
  if (url.searchParams.has('_rsc') || url.searchParams.has('dpl')) return null;
  const hostname = (h.get('host')?.replace(/:\d+$/, '') || url.hostname).replace(/\.$/, '').toLowerCase();
  const sEnv = siteEnv(stringVars(env));
  const site = decideSite(
    { hostname, pathname: url.pathname, search: url.searchParams, previewCookie: cookieValue(h.get('cookie'), 'sovafit_site_preview') },
    sEnv,
  );
  // Once the site is public with its final legal text, every other host sends these two pages to sovafit.app (proxy.ts),
  // so the prebuilt older copy must not answer first.
  if (legal && legalTextLive() && sEnv.isPublic && hostname !== SITE_HOST) return null;
  if (legal) return site.kind === 'not-site' || site.kind === 'legacy-legal' ? `${STATIC_PAGES_DIR}${url.pathname}.json` : null;
  // Snapshots: only the plain signed-out page on the coach site (or staging's), exactly what the build rendered.
  if (site.kind !== 'not-site' || hostname === LEGACY_HOST || url.search !== '' || hasSupabaseSession(h.get('cookie'))) return null;
  return `${STATIC_PAGES_DIR}${url.pathname}.json`;
}

/** A request Next.js must answer itself: a client-side navigation, prefetch, server action or another deploy's tab. */
function nextOnly(request: Request, url: URL): boolean {
  const h = request.headers;
  if (h.has('rsc') || h.has('next-router-prefetch') || h.has('next-action') || h.has('x-deployment-id')) return true;
  return url.searchParams.has('_rsc') || url.searchParams.has('dpl');
}

export type ShellAnswer = { asset: string } | { redirect: string };

/**
 * A coach shell page (SHELL_PAGES) for a plain page load on the coach site, or null when Next.js must answer (as
 * before). The proxy's own first step is kept: a visitor without any Supabase session cookie goes straight to sign-in
 * (`hasSession`), and comes back here afterwards. Every other check happens in the browser (lib/coach-gate) and, for the data, in the database.
 * Never on the old address (staging.sovafit.app redirects every coach page) or the root domain (the public site).
 */
export function shellPageAsset(request: Request, env: Record<string, unknown>, hasSession: boolean): ShellAnswer | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  const shellPath = shellPathOf(url.pathname);
  if (!shellPath || nextOnly(request, url)) return null;
  const h = request.headers;
  const hostname = (h.get('host')?.replace(/:\d+$/, '') || url.hostname).replace(/\.$/, '').toLowerCase();
  if (hostname === LEGACY_HOST) return null;
  const site = decideSite(
    { hostname, pathname: url.pathname, search: url.searchParams, previewCookie: cookieValue(h.get('cookie'), 'sovafit_site_preview') },
    siteEnv(stringVars(env)),
  );
  if (site.kind !== 'not-site') return null;
  if (!hasSession) return { redirect: new URL(signInPath(url.pathname + url.search), url).toString() };
  return { asset: `${STATIC_PAGES_DIR}${shellPath}.json` };
}

/** Any Supabase auth cookie (sb-<project>-auth-token, split into .0, .1… when long): the proxy must refresh it. */
export function hasSupabaseSession(header: string | null): boolean {
  return header !== null && header.split(';').some((part) => part.trim().startsWith('sb-'));
}

/** A fresh nonce, as makeNonce (packages/shared/src/auth/csp.ts) makes it for the proxy. */
export function freshNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/**
 * The built page's HTML with this browser's saved appearance and the light / dark refresh hints (ct-look,
 * lib/light-refresh.ts; ct-look-dark, lib/dark-refresh.ts), as the root layout writes them; null if it can't be.
 */
export function withAppearance(html: string, cookieHeader: string | null): string | null {
  const look = cookieValue(cookieHeader, LOOK_COOKIE);
  const appearance = appearanceFromCookie(cookieValue(cookieHeader, THEME_COOKIE), look);
  const refresh = lookOnFromCookie(look);
  const darkRefresh = darkLookOnFromCookie(cookieValue(cookieHeader, DARK_LOOK_COOKIE));
  if (appearance === WEB_DEFAULT_APPEARANCE && !refresh && !darkRefresh) return html;
  const htmlFrom = `<html lang="en" data-theme="${WEB_DEFAULT_APPEARANCE}"`;
  const metaFrom = chromeMeta(WEB_DEFAULT_APPEARANCE);
  if (!html.includes(htmlFrom) || !html.includes(metaFrom)) return null;
  const looks = `${refresh ? ` ${LOOK_ATTRIBUTE}="${LOOK_ON}"` : ''}${darkRefresh ? ` ${DARK_LOOK_ATTRIBUTE}="${DARK_LOOK_ON}"` : ''}`;
  const htmlTo = `<html lang="en" data-theme="${appearance}"${looks}`;
  return html.replace(htmlFrom, htmlTo).replace(metaFrom, chromeMeta(appearance, refresh, darkRefresh));
}

/** The <meta> tags Next.js writes for themeChrome (root layout's generateViewport). */
export function chromeMeta(appearance: Parameters<typeof themeChrome>[0], refresh = false, darkRefresh = false): string {
  const { colorScheme, themeColor } = themeChrome(appearance, refresh, darkRefresh);
  const colors = typeof themeColor === 'string'
    ? `<meta name="theme-color" content="${themeColor}"/>`
    : themeColor.map((c) => `<meta name="theme-color" media="${c.media}" content="${c.color}"/>`).join('');
  return `${colors}<meta name="color-scheme" content="${colorScheme}"/>`;
}

/** The full response for a built page (HEAD: no body). */
export function staticPageResponse(page: StaticPage, request: Request, nonce: string = freshNonce()): Response | null {
  const themed = withAppearance(page.html, request.headers.get('cookie'));
  if (themed === null) return null;
  const html = themed.replaceAll(NONCE_PLACEHOLDER, nonce);
  const headers = new Headers(STATIC_PAGE_HEADERS);
  for (const [k, v] of page.headers) headers.set(k, v.replaceAll(NONCE_PLACEHOLDER, nonce));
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
