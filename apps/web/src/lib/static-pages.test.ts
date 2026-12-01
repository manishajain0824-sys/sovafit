import { describe, expect, it } from 'vitest';
import { STATIC_PAGES as BUILT, everyPageHeaders } from '../../scripts/static-pages.mjs';
import { STATIC_PAGES, chromeMeta, staticPageAsset, staticPageResponse, withAppearance } from './static-pages';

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
    expect(staticPageAsset(get('https://coach.sovafit.app/sign-in'), {})).toBeNull();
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
