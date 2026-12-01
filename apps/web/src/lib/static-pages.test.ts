import { describe, expect, it } from 'vitest';
import { LEGACY_SITE_HOST } from '@caltracker/shared';
import {
  STATIC_PAGES as BUILT,
  SNAPSHOT_PAGES as BUILT_SNAPSHOTS,
  NONCE_PLACEHOLDER as BUILT_PLACEHOLDER,
  everyPageHeaders,
  snapshotOf,
} from '../../scripts/static-pages.mjs';
import {
  NONCE_PLACEHOLDER,
  SNAPSHOT_PAGES,
  STATIC_PAGES,
  chromeMeta,
  hasSupabaseSession,
  staticPageAsset,
  staticPageResponse,
  withAppearance,
} from './static-pages';

const TOKEN = 'x'.repeat(32);
const get = (url: string, headers: Record<string, string> = {}, method = 'GET') => new Request(url, { method, headers });

describe('staticPageAsset: which requests skip Next.js', () => {
  it('a plain page load of /privacy or /terms on the coach, test and old hosts', () => {
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy'), {})).toBe('cdn-cgi/_sovafit_static/privacy.json');
    expect(staticPageAsset(get('https://test.sovafit.app/terms'), {})).toBe('cdn-cgi/_sovafit_static/terms.json');
    // proxy.ts serves the legal pages on the old host instead of redirecting them.
    expect(staticPageAsset(get('https://staging.sovafit.app/privacy'), {})).toBe('cdn-cgi/_sovafit_static/privacy.json');
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', {}, 'HEAD'), {})).not.toBeNull();
    // A query string doesn't change the page (utm links); only Next's own markers do.
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy?utm_source=app'), {})).not.toBeNull();
  });
  it('the root domain too, unless the visitor is previewing the public site (it shows the site\'s own pages)', () => {
    expect(staticPageAsset(get('https://sovafit.app/privacy'), { MARKETING_PREVIEW_TOKEN: TOKEN })).not.toBeNull();
    expect(staticPageAsset(get('https://sovafit.app/privacy', { cookie: `sovafit_site_preview=${TOKEN}` }), { MARKETING_PREVIEW_TOKEN: TOKEN })).toBeNull();
    expect(staticPageAsset(get(`https://sovafit.app/privacy?preview=${TOKEN}`), { MARKETING_PREVIEW_TOKEN: TOKEN })).toBeNull();
    expect(staticPageAsset(get('https://sovafit.app/privacy?preview=off'), {})).toBeNull();
  });
  it('everything else goes to Next.js', () => {
    expect(staticPageAsset(get('https://coach.sovafit.app/home'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy/'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', {}, 'POST'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', { rsc: '1' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy?_rsc=abc'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', { 'next-router-prefetch': '1' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', { 'next-action': 'x' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy', { 'x-deployment-id': 'dpl-1' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy?dpl=dpl-1'), {})).toBeNull();
  });
  it('the build script copies the same pages', () => {
    expect(BUILT).toEqual(STATIC_PAGES);
  });
});

const DARK_HTML = `<!DOCTYPE html><html lang="en" data-theme="dark" class="f"><head>${chromeMeta('dark')}<style>:root[data-theme="dark"]{}</style></head><body></body></html>`;

describe('withAppearance: the saved theme, as the root layout writes it', () => {
  it('leaves the default (Dark) page alone', () => {
    expect(withAppearance(DARK_HTML, null)).toBe(DARK_HTML);
    expect(withAppearance(DARK_HTML, 'ct-theme=dark')).toBe(DARK_HTML);
    expect(withAppearance(DARK_HTML, 'ct-theme=bogus')).toBe(DARK_HTML);
  });
  it('Light: <html data-theme> and the browser bar colours, not the token CSS', () => {
    const html = withAppearance(DARK_HTML, 'a=1; ct-theme=light')!;
    expect(html).toContain('<html lang="en" data-theme="light"');
    expect(html).toContain(chromeMeta('light'));
    expect(html).not.toContain(chromeMeta('dark'));
    expect(html).toContain(':root[data-theme="dark"]{}');
  });
  it('Match my device: both colours by media query', () => {
    expect(withAppearance(DARK_HTML, 'ct-theme=system')).toContain('media="(prefers-color-scheme: light)"');
  });
  it('a page it does not recognise: null, so Next.js renders it', () => {
    expect(withAppearance('<!DOCTYPE html><html lang="en">', 'ct-theme=light')).toBeNull();
  });
});

describe('staticPageResponse', () => {
  const page = { html: DARK_HTML, headers: [['X-Frame-Options', 'DENY'], ['X-Sovafit-Build', 'staging:abc']] as [string, string][] };
  it('the build headers plus what Next.js sent for these pages', async () => {
    const res = staticPageResponse(page, get('https://coach.sovafit.app/privacy'))!;
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('private, no-cache, no-store, max-age=0, must-revalidate');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-sovafit-build')).toBe('staging:abc');
    expect(await res.text()).toBe(DARK_HTML);
  });
  it('HEAD: no body', async () => {
    expect(await staticPageResponse(page, get('https://coach.sovafit.app/privacy', {}, 'HEAD'))!.text()).toBe('');
  });
});

describe('everyPageHeaders (scripts/static-pages.mjs)', () => {
  it('reads next.config.ts headers for every path from the routes manifest', () => {
    const manifest = { headers: [{ source: '/other', headers: [] }, { source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] }] };
    expect(everyPageHeaders(manifest)).toEqual([['X-Frame-Options', 'DENY']]);
  });
  it('fails the build when they are missing', () => {
    expect(() => everyPageHeaders({ headers: [] })).toThrow();
  });
});

describe('sign-in snapshots: only the plain signed-out page skips Next.js', () => {
  it('the plain page on the coach and test hosts', () => {
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in'), {})).toBe('cdn-cgi/_sovafit_static/sign-in.json');
    expect(staticPageAsset(get('https://test.sovafit.app/forgot-password'), {})).toBe('cdn-cgi/_sovafit_static/forgot-password.json');
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in', { cookie: 'ct-theme=light; ph_x=1' }), {})).not.toBeNull();
  });
  it('a Supabase session cookie, any query, the root domain or the old host: Next.js and the proxy, as before', () => {
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in', { cookie: 'sb-abc-auth-token.0=x' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in?error=link'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in?next=%2Fclients'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in?welcome=1'), {})).toBeNull();
    expect(staticPageAsset(get('https://sovafit.app/sign-in'), {})).toBeNull();
    expect(staticPageAsset(get(`https://${LEGACY_SITE_HOST}/sign-in`), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in', {}, 'POST'), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in', { 'next-action': 'abc' }), {})).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in', { rsc: '1' }), {})).toBeNull();
  });
  it('hasSupabaseSession', () => {
    expect(hasSupabaseSession(null)).toBe(false);
    expect(hasSupabaseSession('ct-theme=dark; ct_session_step=x')).toBe(false);
    expect(hasSupabaseSession('ct-theme=dark; sb-ref-auth-token=x')).toBe(true);
  });
  it('the build script snapshots the same pages with the same placeholder', () => {
    expect(BUILT_SNAPSHOTS).toEqual(SNAPSHOT_PAGES);
    expect(BUILT_PLACEHOLDER).toBe(NONCE_PLACEHOLDER);
  });
  it('a fresh nonce on every response, in the scripts and the report-only policy', async () => {
    const page = {
      html: `${DARK_HTML.replace('<body>', `<body><script nonce="${NONCE_PLACEHOLDER}">1</script>`)}`,
      headers: [['Content-Security-Policy-Report-Only', `script-src 'self' 'nonce-${NONCE_PLACEHOLDER}' 'strict-dynamic'`]] as [string, string][],
    };
    const a = staticPageResponse(page, get('https://coach.sovafit.app/sign-in'))!;
    const b = staticPageResponse(page, get('https://coach.sovafit.app/sign-in'))!;
    const nonceA = /'nonce-([^']+)'/.exec(a.headers.get('content-security-policy-report-only')!)![1]!;
    expect(nonceA).not.toBe(NONCE_PLACEHOLDER);
    expect(await a.text()).toContain(`<script nonce="${nonceA}">`);
    expect(b.headers.get('content-security-policy-report-only')).not.toBe(a.headers.get('content-security-policy-report-only'));
  });
});

describe('snapshotOf (scripts/static-pages.mjs)', () => {
  const key = '0x4AAAAtest';
  const ok = {
    status: 200,
    headers: [
      ['content-security-policy-report-only', "script-src 'nonce-N0nce+/='"],
      ['date', 'Tue'],
      ['x-sovafit-build', 'staging:abc'],
    ] as [string, string][],
    html: `<!DOCTYPE html><script nonce="N0nce+/=">self.__next_f.push([1,"{\\"siteKey\\":\\"${key}\\"}"])</script>`,
  };
  it('placeholder wherever the nonce was; drops per-response headers and next start\'s Vary: accept-encoding', () => {
    const snap = snapshotOf({
      ...ok,
      headers: [...ok.headers, ['link', '</f.woff2>; rel=preload; nonce="N0nce+/="; type="font/woff2"'], ['vary', 'rsc, accept-encoding']],
    }, key);
    expect(snap.html).toContain(`<script nonce="${NONCE_PLACEHOLDER}">self.__next_f`);
    expect(snap.html).not.toContain('N0nce');
    expect(snap.headers).toEqual([
      ['content-security-policy-report-only', `script-src 'nonce-${NONCE_PLACEHOLDER}'`],
      ['x-sovafit-build', 'staging:abc'],
      ['link', `</f.woff2>; rel=preload; nonce="${NONCE_PLACEHOLDER}"; type="font/woff2"`],
      ['vary', 'rsc'],
    ]);
  });
  it('refuses a render that is not shareable', () => {
    expect(() => snapshotOf({ ...ok, status: 307 }, key)).toThrow();
    expect(() => snapshotOf({ ...ok, headers: [...ok.headers, ['set-cookie', 'a=b']] }, key)).toThrow(/cookie/);
    expect(() => snapshotOf({ ...ok, headers: [['x', 'y']] }, key)).toThrow(/nonce/);
    expect(() => snapshotOf(ok, '0xOTHER')).toThrow(/site key/);
  });
});
