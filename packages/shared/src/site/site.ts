/**
 * The coach website's address: the single source of truth for code (web, mobile, shared). Config files that can't import
 * it (wrangler routes, the deploy workflow, the staging smoke config) are checked against it by
 * scripts/site-config.unit.test.ts, so they can't drift apart. Moving the site again = change it here, then fix what
 * that test reports. docs/runbooks/apex-cutover.md has the hosted settings (Supabase Site URL, passkey RP ID).
 */
export const SITE_HOST = 'sovafit.app';
export const SITE_URL = `https://${SITE_HOST}`;

/**
 * Older addresses of the coach site. They keep pointing at the same Worker and answer every request with a permanent
 * redirect to SITE_URL (same path and query), so invite and password-reset emails already sent, bookmarks and the links
 * built into older iPhone builds keep working. Never drop one while an email or app build might still use it.
 */
export const LEGACY_SITE_HOSTS: readonly string[] = ['staging.sovafit.app'];

/**
 * Where a request to an old address should go: SITE_URL with the same path and query, or null when the host isn't an
 * old address. A trailing dot ("staging.sovafit.app.") and upper case are the same host. The fragment never reaches a
 * server, so the browser keeps it itself.
 */
export function legacySiteRedirect(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!LEGACY_SITE_HOSTS.includes(host)) return null;
  return `${SITE_URL}${url.pathname}${url.search}`;
}
