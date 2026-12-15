// The public website on the root domain (sovafit.app): which requests it serves, and the pre-launch gate.
// Pure (no Next.js imports), so the proxy and the tests share it. How to make the site public:
// docs/runbooks/public-site.md.
//
// Until launch the site is hidden: MARKETING_SITE_PUBLIC is unset or anything but "true". Then the root domain behaves
// as it always has (every page goes to the coach site with a 307, /privacy and /terms show the existing legal pages),
// except for someone holding the preview link: sovafit.app/?preview=<MARKETING_PREVIEW_TOKEN> sets an httpOnly cookie
// and from then on that browser sees the site. Hidden or previewed, every site page says noindex (header and meta).

import { LEGAL_IDENTITY_IS_PLACEHOLDER } from './legal-identity';
import { sellerCompleteFromProcessEnv } from './seller';

/** The root domain. */
export const SITE_HOST = 'sovafit.app';

/** The pages of the public site, by their address on the root domain. */
export const SITE_PATHS = ['/', '/pricing', '/features', '/gyms', '/signup', '/contact', '/terms', '/privacy', '/refund', '/delete-account'] as const;
export type SitePath = (typeof SITE_PATHS)[number];

/** Where those pages live in the app (app/marketing/…). Only reachable through the proxy's rewrite on the root domain. */
export const SITE_PREFIX = '/marketing';

/**
 * /privacy and /terms already exist (app/(legal)): the phone app and the App Store link to sovafit.app/privacy and
 * /terms (PRIVACY_URL, TERMS_URL), and the coach site links them by path. They keep serving those pages everywhere,
 * except that a previewer on the root domain sees the site's versions.
 */
export const LEGACY_LEGAL_PATHS: readonly string[] = ['/privacy', '/terms'];

/**
 * The site's Terms and Privacy pages are drafts. While false, making the site public still leaves sovafit.app/privacy
 * and /terms on the existing, complete legal pages (the App Store's privacy link must never show a draft). Set it to
 * true in the same change that puts the final text into app/marketing/privacy and /terms. It has no effect while
 * legal-identity.ts still holds placeholders (LEGAL_IDENTITY_IS_PLACEHOLDER), and a test fails in that state.
 */
export const SITE_LEGAL_FINAL = false;

/**
 * Whether the site's legal pages replace the existing ones. Never while legal-identity.ts is still a draft,
 * or while any seller detail (legal name, address, phone, GSTIN: NEXT_PUBLIC_SELLER_*, see seller.ts) is unset, whatever
 * SITE_LEGAL_FINAL says.
 */
export function legalTextLive(final: boolean = SITE_LEGAL_FINAL, placeholder: boolean = LEGAL_IDENTITY_IS_PLACEHOLDER,
  sellerSet: boolean = sellerCompleteFromProcessEnv(),
): boolean {
  return final && !placeholder && sellerSet;
}

/** The preview cookie: holds the preview token, httpOnly, two weeks. */
export const PREVIEW_COOKIE = 'sovafit_site_preview';
export const PREVIEW_PARAM = 'preview';
export const PREVIEW_MAX_AGE_SECONDS = 60 * 60 * 24 * 14;
/** A shorter token is ignored (the preview stays shut), so a weak placeholder can't open the site. */
export const PREVIEW_TOKEN_MIN_LENGTH = 24;

export type SiteEnv = {
  isPublic: boolean;
  /** MARKETING_PREVIEW_TOKEN, or null when unset or too short (no preview possible). */
  previewToken: string | null;
  /**
   * MARKETING_DEV_HOST: one more host that counts as the root domain, for local development and the e2e run (e.g.
   * 127.0.0.1). Only loopback names are accepted, so a typo can't turn a real host into the site.
   */
  devHost: string | null;
};

export function siteEnv(env: Record<string, string | undefined> = process.env): SiteEnv {
  const token = env.MARKETING_PREVIEW_TOKEN?.trim() ?? '';
  const dev = env.MARKETING_DEV_HOST?.trim().toLowerCase() ?? '';
  const loopback = dev === 'localhost' || dev === '127.0.0.1' || dev.endsWith('.localhost');
  return {
    isPublic: env.MARKETING_SITE_PUBLIC?.trim().toLowerCase() === 'true',
    previewToken: token.length >= PREVIEW_TOKEN_MIN_LENGTH ? token : null,
    devHost: loopback ? dev : null,
  };
}

/** "sovafit.app." and "SOVAFIT.app" are the root domain too. */
export function isSiteHost(hostname: string, env: SiteEnv): boolean {
  const h = hostname.replace(/\.$/, '').toLowerCase();
  return h === SITE_HOST || (env.devHost !== null && h === env.devHost);
}

/** Compares in time that doesn't depend on where the strings first differ. */
export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type SiteRequest = { hostname: string; pathname: string; search: URLSearchParams; previewCookie: string | undefined };

export type SiteDecision =
  /** Not the root domain: the coach site's own rules apply. */
  | { kind: 'not-site' }
  /** Root domain, not a site page or the site is hidden: today's temporary redirect to the coach site. */
  | { kind: 'coach' }
  /** Root domain /privacy or /terms served by the existing legal pages, as today. */
  | { kind: 'legacy-legal' }
  /** A good preview link: set the cookie and load the same address without the token. */
  | { kind: 'preview-on'; location: string }
  /** ?preview=off: forget the cookie. */
  | { kind: 'preview-off'; location: string }
  /** /robots.txt on the root domain: everything disallowed until the site is public. */
  | { kind: 'robots'; body: string }
  /** Serve the site page at `rewrite`; `noindex` while the site is not public. */
  | { kind: 'render'; rewrite: string; noindex: boolean };

function sitePath(pathname: string): SitePath | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (SITE_PATHS as readonly string[]).includes(p) ? (p as SitePath) : null;
}

/** The address without the preview parameter (path plus the rest of the query). */
function withoutPreview(path: string, search: URLSearchParams): string {
  const rest = new URLSearchParams(search);
  rest.delete(PREVIEW_PARAM);
  const q = rest.toString();
  return q ? `${path}?${q}` : path;
}

export function decideSite(req: SiteRequest, env: SiteEnv): SiteDecision {
  if (!isSiteHost(req.hostname, env)) return { kind: 'not-site' };
  if (req.pathname === '/robots.txt') return { kind: 'robots', body: robotsTxt(env.isPublic) };
  const path = sitePath(req.pathname);
  if (!path) return { kind: 'coach' };

  const asked = req.search.get(PREVIEW_PARAM);
  if (asked === 'off') return { kind: 'preview-off', location: withoutPreview(path, req.search) };
  if (asked !== null && env.previewToken && sameSecret(asked, env.previewToken)) {
    return { kind: 'preview-on', location: withoutPreview(path, req.search) };
  }

  const previewing = Boolean(env.previewToken && req.previewCookie && sameSecret(req.previewCookie, env.previewToken));
  const legacyLegal = LEGACY_LEGAL_PATHS.includes(path);
  if (!env.isPublic && !previewing) return legacyLegal ? { kind: 'legacy-legal' } : { kind: 'coach' };
  // Public: the App Store's privacy and terms links keep the complete pages until the site's legal text is final.
  if (legacyLegal && !legalTextLive() && !previewing) return { kind: 'legacy-legal' };
  return { kind: 'render', rewrite: path === '/' ? SITE_PREFIX : `${SITE_PREFIX}${path}`, noindex: !env.isPublic };
}

/** The root domain's robots.txt. Hidden: crawl nothing. Public: crawl the site. */
export function robotsTxt(isPublic: boolean): string {
  return isPublic ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n';
}

/** A request for the site's own folder by its real path, on any host: 404 (only the rewrite may reach it). */
export function isSiteInternalPath(pathname: string): boolean {
  return pathname === SITE_PREFIX || pathname.startsWith(`${SITE_PREFIX}/`);
}
