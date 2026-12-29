import { describe, expect, it } from 'vitest';
import { LEGACY_SITE_HOST } from '@caltracker/shared';
import {
  STATIC_PAGES as BUILT,
  SNAPSHOT_PAGES as BUILT_SNAPSHOTS,
  NONCE_PLACEHOLDER as BUILT_PLACEHOLDER,
  SHELL_PAGES as BUILT_SHELLS,
  everyPageHeaders,
  publicEnv,
  snapshotOf,
} from '../../scripts/static-pages.mjs';
import {
  NONCE_PLACEHOLDER,
  SHELL_PAGES,
  SNAPSHOT_PAGES,
  STATIC_PAGES,
  chromeMeta,
  hasSupabaseSession,
  shellPageAsset,
  staticPageAsset,
  staticPageResponse,
  withAppearance,
} from './static-pages';

const TOKEN = 'x'.repeat(32);
const get = (url: string, headers: Record<string, string> = {}, method = 'GET') => new Request(url, { method, headers });

describe('staticPageAsset: which requests skip Next.js', () => {
  it('once the site is public with final legal text, no other host gets the prebuilt older pages (the proxy redirects)', () => {
    const on = { MARKETING_SITE_PUBLIC: 'true' };
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy'), on)).toBeNull();
    expect(staticPageAsset(get('https://test.sovafit.app/terms'), on)).toBeNull();
    expect(staticPageAsset(get('https://staging.sovafit.app/privacy'), on)).toBeNull();
    expect(staticPageAsset(get('https://coach.sovafit.app/privacy'), { MARKETING_SITE_PUBLIC: 'false' })).not.toBeNull();
  });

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

describe('shellPageAsset: coach shell pages (no Next.js, the browser checks the session)', () => {
  const asset = { asset: 'cdn-cgi/_sovafit_static/activity.json' };
  it('a plain page load of /activity with a session cookie, on the coach and test hosts (any query)', () => {
    expect(shellPageAsset(get('https://coach.sovafit.app/activity'), {}, true)).toEqual(asset);
    expect(shellPageAsset(get('https://test.sovafit.app/activity?client=x&page=2'), {}, true)).toEqual(asset);
    expect(shellPageAsset(get('https://coach.sovafit.app/activity', {}, 'HEAD'), {}, true)).toEqual(asset);
    expect(shellPageAsset(get('https://coach.sovafit.app/home?needs=missed'), {}, true)).toEqual({ asset: 'cdn-cgi/_sovafit_static/home.json' });
  });
  it('no session cookie at all: straight to sign-in, and back here afterwards, as the proxy does', () => {
    expect(shellPageAsset(get('https://coach.sovafit.app/activity?page=2'), {}, false)).toEqual({ redirect: 'https://coach.sovafit.app/sign-in?next=%2Factivity%3Fpage%3D2' });
    expect(shellPageAsset(get('https://coach.sovafit.app/schedule'), {}, false)).toEqual({ redirect: 'https://coach.sovafit.app/sign-in?next=%2Fschedule' });
    // Everyone lands on /home anyway.
    expect(shellPageAsset(get('https://coach.sovafit.app/home'), {}, false)).toEqual({ redirect: 'https://coach.sovafit.app/sign-in' });
  });
  it('the old address and the root domain keep their own behaviour (redirects, public site): Next.js', () => {
    expect(shellPageAsset(get('https://staging.sovafit.app/activity'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://STAGING.sovafit.app./activity'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://sovafit.app/activity'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://sovafit.app/activity'), { MARKETING_PREVIEW_TOKEN: TOKEN }, false)).toBeNull();
  });
  it('navigations, prefetches, actions, other deploys\' tabs and other pages: Next.js', () => {
    expect(shellPageAsset(get('https://coach.sovafit.app/activity', { rsc: '1' }), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/activity', { 'next-router-prefetch': '1' }), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/activity?_rsc=1'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/activity', { 'x-deployment-id': 'd' }), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/activity', {}, 'POST'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/activity/'), {}, true)).toBeNull();
    expect(shellPageAsset(get('https://coach.sovafit.app/clients'), {}, true)).toBeNull();
  });
  it('the build script copies the same shells', () => {
    expect(BUILT_SHELLS).toEqual(SHELL_PAGES);
  });
});

describe('publicEnv: the build\'s public Supabase settings for worker.ts', () => {
  it('takes them from the environment', () => {
    expect(publicEnv('/nonexistent', { NEXT_PUBLIC_SUPABASE_URL: 'https://p.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1' }))
      .toEqual({ supabaseUrl: 'https://p.supabase.co', supabasePublicKey: 'sb_publishable_1' });
  });
  it('fails the build without them, or with a secret key', () => {
    expect(() => publicEnv('/nonexistent', {})).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => publicEnv('/nonexistent', { NEXT_PUBLIC_SUPABASE_URL: 'https://p.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_1' })).toThrow(/secret/);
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
  it('light refresh hint (ct-look): data-look, and Match my device when nothing is saved', () => {
    const html = withAppearance(DARK_HTML, 'ct-look=refresh')!;
    expect(html).toContain('<html lang="en" data-theme="system" data-look="refresh" class="f"');
    expect(html).toContain('media="(prefers-color-scheme: light)" content="#F0F0ED"');
  });
  it('light refresh hint keeps an explicit Dark or Light', () => {
    expect(withAppearance(DARK_HTML, 'ct-look=refresh; ct-theme=dark')).toContain('<html lang="en" data-theme="dark" data-look="refresh" class="f"');
    expect(withAppearance(DARK_HTML, 'ct-theme=light; ct-look=refresh')).toContain('<html lang="en" data-theme="light" data-look="refresh"');
  });
  it('dark refresh hint (ct-look-dark): data-look-dark and the refreshed dark bar colour, appearance unchanged', () => {
    const html = withAppearance(DARK_HTML, 'ct-look-dark=refresh')!;
    expect(html).toContain('<html lang="en" data-theme="dark" data-look-dark="refresh" class="f"');
    expect(html).toContain(chromeMeta('dark', false, true));
    expect(html).toContain('content="#17191B"');
    expect(withAppearance(DARK_HTML, 'ct-look=refresh; ct-look-dark=refresh; ct-theme=dark')).toContain('<html lang="en" data-theme="dark" data-look="refresh" data-look-dark="refresh" class="f"');
    expect(withAppearance(DARK_HTML, 'ct-look-dark=yes')).toBe(DARK_HTML);
  });
  it('an unknown ct-look value is ignored', () => {
    expect(withAppearance(DARK_HTML, 'ct-look=yes')).toBe(DARK_HTML);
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
