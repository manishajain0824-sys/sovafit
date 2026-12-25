import { describe, expect, it } from 'vitest';
import { LEGAL_IDENTITY_IS_PLACEHOLDER } from './legal-identity';
import { SITE_LEGAL_FINAL, SITE_PATHS, decideSite, legalTextLive, isSiteHost, isSiteInternalPath, sameSecret, siteEnv, type SiteEnv } from './gate';

const TOKEN = 'preview-token-0123456789abcdef';
const hidden: SiteEnv = { isPublic: false, previewToken: TOKEN, devHost: null };
const live: SiteEnv = { isPublic: true, previewToken: TOKEN, devHost: null };

const ask = (env: SiteEnv, path: string, opts: { query?: string; cookie?: string; host?: string } = {}) =>
  decideSite({ hostname: opts.host ?? 'sovafit.app', pathname: path, search: new URLSearchParams(opts.query ?? ''), previewCookie: opts.cookie }, env);

describe('siteEnv', () => {
  it('is hidden unless MARKETING_SITE_PUBLIC is exactly true (any case)', () => {
    expect(siteEnv({}).isPublic).toBe(false);
    expect(siteEnv({ MARKETING_SITE_PUBLIC: 'false' }).isPublic).toBe(false);
    expect(siteEnv({ MARKETING_SITE_PUBLIC: '1' }).isPublic).toBe(false);
    expect(siteEnv({ MARKETING_SITE_PUBLIC: 'yes' }).isPublic).toBe(false);
    expect(siteEnv({ MARKETING_SITE_PUBLIC: 'TRUE' }).isPublic).toBe(true);
  });
  it('ignores a missing or short preview token', () => {
    expect(siteEnv({}).previewToken).toBeNull();
    expect(siteEnv({ MARKETING_PREVIEW_TOKEN: 'short' }).previewToken).toBeNull();
    expect(siteEnv({ MARKETING_PREVIEW_TOKEN: TOKEN }).previewToken).toBe(TOKEN);
  });
  it('accepts only loopback names as the development host', () => {
    expect(siteEnv({ MARKETING_DEV_HOST: '127.0.0.1' }).devHost).toBe('127.0.0.1');
    expect(siteEnv({ MARKETING_DEV_HOST: 'site.localhost' }).devHost).toBe('site.localhost');
    expect(siteEnv({ MARKETING_DEV_HOST: 'coach.sovafit.app' }).devHost).toBeNull();
    expect(siteEnv({ MARKETING_DEV_HOST: 'evil.com' }).devHost).toBeNull();
  });
});

describe('isSiteHost', () => {
  it('is the root domain only (and the dev host when set)', () => {
    expect(isSiteHost('sovafit.app', hidden)).toBe(true);
    expect(isSiteHost('SOVAFIT.app.', hidden)).toBe(true);
    expect(isSiteHost('coach.sovafit.app', hidden)).toBe(false);
    expect(isSiteHost('staging.sovafit.app', hidden)).toBe(false);
    expect(isSiteHost('127.0.0.1', hidden)).toBe(false);
    expect(isSiteHost('127.0.0.1', { ...hidden, devHost: '127.0.0.1' })).toBe(true);
  });
});

describe('decideSite: hidden (before launch)', () => {
  it('keeps today’s redirect to the coach site for every site page', () => {
    for (const p of SITE_PATHS.filter((x) => x !== '/privacy' && x !== '/terms')) expect(ask(hidden, p)).toEqual({ kind: 'coach' });
  });
  it('keeps the existing privacy policy and terms', () => {
    expect(ask(hidden, '/privacy')).toEqual({ kind: 'legacy-legal' });
    expect(ask(hidden, '/terms')).toEqual({ kind: 'legacy-legal' });
  });
  it('a wrong token or cookie opens nothing', () => {
    expect(ask(hidden, '/', { query: 'preview=nope' })).toEqual({ kind: 'coach' });
    expect(ask(hidden, '/pricing', { cookie: 'nope' })).toEqual({ kind: 'coach' });
    expect(ask(hidden, '/', { query: `preview=${TOKEN}x` })).toEqual({ kind: 'coach' });
  });
  it('with no token configured, even an empty cookie or param opens nothing', () => {
    const none: SiteEnv = { ...hidden, previewToken: null };
    expect(ask(none, '/', { query: 'preview=' })).toEqual({ kind: 'coach' });
    expect(ask(none, '/', { cookie: '' })).toEqual({ kind: 'coach' });
    expect(ask(none, '/', { query: `preview=${TOKEN}`, cookie: TOKEN })).toEqual({ kind: 'coach' });
  });
  it('the right token sets the cookie and drops the token from the address (other params stay)', () => {
    expect(ask(hidden, '/', { query: `preview=${TOKEN}` })).toEqual({ kind: 'preview-on', location: '/' });
    expect(ask(hidden, '/pricing/', { query: `region=in&preview=${TOKEN}` })).toEqual({ kind: 'preview-on', location: '/pricing?region=in' });
  });
  it('with the cookie the pages render, noindex', () => {
    expect(ask(hidden, '/', { cookie: TOKEN })).toEqual({ kind: 'render', rewrite: '/marketing', noindex: true });
    expect(ask(hidden, '/gyms', { cookie: TOKEN })).toEqual({ kind: 'render', rewrite: '/marketing/gyms', noindex: true });
    expect(ask(hidden, '/privacy', { cookie: TOKEN })).toEqual({ kind: 'render', rewrite: '/marketing/privacy', noindex: true });
  });
  it('?preview=off forgets the cookie', () => {
    expect(ask(hidden, '/features', { query: 'preview=off', cookie: TOKEN })).toEqual({ kind: 'preview-off', location: '/features' });
  });
});

describe('decideSite: public', () => {
  it('renders every page without noindex', () => {
    expect(ask(live, '/')).toEqual({ kind: 'render', rewrite: '/marketing', noindex: false });
    expect(ask(live, '/refund')).toEqual({ kind: 'render', rewrite: '/marketing/refund', noindex: false });
  });
  it('serves the public delete-account page (Google Play needs a web link)', () => {
    expect(ask(live, '/delete-account')).toEqual({ kind: 'render', rewrite: '/marketing/delete-account', noindex: false });
  });
  it('serves the site’s own privacy policy and terms at the App Store addresses once the legal text is final', () => {
    expect(legalTextLive()).toBe(true);
    expect(ask(live, '/privacy')).toEqual({ kind: 'render', rewrite: '/marketing/privacy', noindex: false });
    expect(ask(live, '/terms')).toEqual({ kind: 'render', rewrite: '/marketing/terms', noindex: false });
  });
});

// Coach sign-up records a yes to the texts its form links to (lib/agreement-texts.ts), so whoever can open /signup must be
// able to open each of them. If this fails, the record would be false: fix the gate, or SIGNUP_TEXTS and the form.
describe('the texts named on /signup open whenever /signup does', () => {
  const envs: SiteEnv[] = [hidden, live, { ...hidden, previewToken: null }, { ...live, previewToken: null }];
  const cookies = ['', 'nope', TOKEN];
  it.each(['/terms', '/privacy', '/refund'])('%s', (text) => {
    expect(ask(live, '/signup').kind).toBe('render');
    for (const env of envs) {
      for (const cookie of cookies) {
        if (ask(env, '/signup', { cookie }).kind !== 'render') continue;
        expect(ask(env, text, { cookie })).toMatchObject({ kind: 'render', rewrite: `/marketing${text}` });
      }
    }
  });
  it('/refund and /signup are open or shut together', () => {
    for (const env of envs) for (const cookie of cookies) expect(ask(env, '/refund', { cookie }).kind).toBe(ask(env, '/signup', { cookie }).kind);
  });
});

describe('decideSite: everything else', () => {
  it('other hosts are not the site', () => {
    expect(ask(live, '/', { host: 'coach.sovafit.app' })).toEqual({ kind: 'not-site' });
    expect(ask(hidden, '/pricing', { host: 'staging.sovafit.app', cookie: TOKEN })).toEqual({ kind: 'not-site' });
  });
  it('other root-domain paths still go to the coach site (sign-in, invites, the internal folder)', () => {
    expect(ask(live, '/sign-in')).toEqual({ kind: 'coach' });
    expect(ask(live, '/invite/abc')).toEqual({ kind: 'coach' });
    expect(ask(live, '/marketing/pricing')).toEqual({ kind: 'coach' });
    expect(ask(hidden, '/home', { cookie: TOKEN })).toEqual({ kind: 'coach' });
  });
  it('the internal folder is recognised', () => {
    expect(isSiteInternalPath('/marketing')).toBe(true);
    expect(isSiteInternalPath('/marketing/pricing')).toBe(true);
    expect(isSiteInternalPath('/marketingx')).toBe(false);
  });
});

describe('robots.txt on the root domain', () => {
  it('disallows everything while hidden (even for a previewer) and allows crawling once public', () => {
    expect(ask(hidden, '/robots.txt')).toEqual({ kind: 'robots', body: 'User-agent: *\nDisallow: /\n' });
    expect(ask(hidden, '/robots.txt', { cookie: TOKEN })).toEqual({ kind: 'robots', body: 'User-agent: *\nDisallow: /\n' });
    expect(ask(live, '/robots.txt')).toEqual({ kind: 'robots', body: 'User-agent: *\nAllow: /\n' });
  });
  it('is the root domain’s only: other hosts keep their own', () => {
    expect(ask(live, '/robots.txt', { host: 'coach.sovafit.app' })).toEqual({ kind: 'not-site' });
  });
});

describe('sameSecret', () => {
  it('compares exactly', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('abc', 'abcd')).toBe(false);
  });
});

describe('legal text go-live guard', () => {
  it('never puts the site legal text live while the business identity is a placeholder', () => {
    expect(legalTextLive(true, true)).toBe(false);
    expect(legalTextLive(false, true)).toBe(false);
    expect(legalTextLive(false, false)).toBe(false);
    expect(legalTextLive(true, false)).toBe(true);
  });
  it('SITE_LEGAL_FINAL is not switched on while legal-identity.ts still holds made-up values', () => {
    expect(SITE_LEGAL_FINAL && LEGAL_IDENTITY_IS_PLACEHOLDER).toBe(false);
  });
});
