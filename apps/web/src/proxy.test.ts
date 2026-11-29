import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { COACH_HOST, LEGACY_SITE_HOST, PERMISSIONS_POLICY, UNIVERSAL_LINK_HOSTS } from '@caltracker/shared';

let seen: NextRequest | null = null;
vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: (r: NextRequest) => {
    seen = r;
    return Promise.resolve(NextResponse.next({ request: r }));
  },
}));

import { AASA_PATH, config, proxy, servedOnLegacyHost } from './proxy';
import nextConfig from '../next.config';

describe('proxy: Content-Security-Policy', () => {
  it('sends a nonce-based policy (report-only) and hands the same nonce to Next.js', async () => {
    const res = await proxy(new NextRequest('https://coach.sovafit.app/home'));
    const csp = res.headers.get('content-security-policy-report-only') ?? '';
    const nonce = seen?.headers.get('x-nonce');
    expect(nonce).toBeTruthy();
    expect(csp).toContain(`'nonce-${nonce}'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(seen?.headers.get('content-security-policy-report-only')).toBe(csp);
  });
  it('a new nonce on every request', async () => {
    const a = (await proxy(new NextRequest('https://coach.sovafit.app/home'))).headers.get('content-security-policy-report-only');
    const b = (await proxy(new NextRequest('https://coach.sovafit.app/home'))).headers.get('content-security-policy-report-only');
    expect(a).not.toBe(b);
  });
});

describe('next.config security headers', () => {
  it('keeps the enforced frame-ancestors and sends the shared Permissions-Policy', async () => {
    const rules = await nextConfig.headers!();
    const headers = Object.fromEntries(rules[0]!.headers.map((h) => [h.key, h.value]));
    expect(headers['Content-Security-Policy']).toBe("frame-ancestors 'none'");
    expect(headers['Permissions-Policy']).toBe(PERMISSIONS_POLICY);
  });
});

/** The matcher is `/(<regex>)`: true when the proxy (session check, root-domain redirect) runs for the path. */
const runsOn = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

describe('proxy matcher', () => {
  it('leaves Apple’s universal-links file alone (no session, no redirect)', () => {
    expect(runsOn('/.well-known/apple-app-site-association')).toBe(false);
  });
  it('still runs for app pages, invite pages and look-alike paths', () => {
    expect(runsOn('/clients')).toBe(true);
    expect(runsOn('/invite/abc')).toBe(true);
    expect(runsOn('/.well-known/apple-app-site-association-x')).toBe(true);
    expect(runsOn('/.well-known/other')).toBe(true);
  });
  it('keeps the existing public files public', () => {
    expect(runsOn('/privacy')).toBe(false);
    expect(runsOn('/email/logo.png')).toBe(false);
  });
});

describe('universal links on both hosts', () => {
  it('the matcher keeps the AASA exclusion (a merge that rewrites the matcher must keep it)', () => {
    expect(AASA_PATH).toBe('/.well-known/apple-app-site-association');
    expect(config.matcher.join(' ')).toContain('.well-known/apple-app-site-association$');
    expect(runsOn(AASA_PATH)).toBe(false);
  });

  it('the apex serves the file itself (no 307), and sends invite pages to the coach site', async () => {
    const file = await proxy(new NextRequest(`https://sovafit.app${AASA_PATH}`));
    expect(file.status).toBe(200);
    expect(file.headers.get('location')).toBeNull();
    const invite = await proxy(new NextRequest('https://sovafit.app/invite/abc'));
    expect(invite.status).toBe(307);
    expect(invite.headers.get('location')).toBe('https://coach.sovafit.app/invite/abc');
    expect(invite.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the coach host (coach.sovafit.app)', () => {
  it('serves the site: no redirect, the session check and the CSP', async () => {
    const res = await proxy(new NextRequest(`https://${COACH_HOST}/home`));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(seen?.nextUrl.hostname).toBe(COACH_HOST);
    const nonce = seen?.headers.get('x-nonce');
    expect(res.headers.get('content-security-policy-report-only')).toContain(`'nonce-${nonce}'`);
    const invite = await proxy(new NextRequest(`https://${COACH_HOST}/invite/abc`));
    expect(invite.headers.get('location')).toBeNull();
  });

  it('serves the universal-links file (no redirect), and the app claims the host', async () => {
    const file = await proxy(new NextRequest(`https://${COACH_HOST}${AASA_PATH}`));
    expect(file.status).toBe(200);
    expect(file.headers.get('location')).toBeNull();
    expect(UNIVERSAL_LINK_HOSTS).toContain(COACH_HOST);
  });
});

describe('the old host (staging.sovafit.app) after the cut-over', () => {
  it('sends pages to the coach host for good (301), keeping the path and query', async () => {
    const res = await proxy(new NextRequest('https://staging.sovafit.app/clients/42?tab=notes&x=%40'));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`https://${COACH_HOST}/clients/42?tab=notes&x=%40`);
    const root = await proxy(new NextRequest('https://staging.sovafit.app/'));
    expect(root.headers.get('location')).toBe(`https://${COACH_HOST}/`);
    const dotted = await proxy(new NextRequest('https://staging.sovafit.app./sign-in'));
    expect(dotted.headers.get('location')).toBe(`https://${COACH_HOST}/sign-in`);
  });

  it('keeps the method of a form post (308), so a tab left open on staging still works', async () => {
    const res = await proxy(new NextRequest('https://staging.sovafit.app/sign-in', { method: 'POST' }));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe(`https://${COACH_HOST}/sign-in`);
  });

  it('still serves invite pages itself (old emails and iPhone builds before 18), with the session check and CSP', async () => {
    const invite = await proxy(new NextRequest(`https://${LEGACY_SITE_HOST}/invite/abc?x=1`));
    expect(invite.status).toBe(200);
    expect(invite.headers.get('location')).toBeNull();
    expect(seen?.nextUrl.hostname).toBe(LEGACY_SITE_HOST);
    expect(invite.headers.get('content-security-policy-report-only')).toContain("frame-ancestors 'none'");
    expect(servedOnLegacyHost('/invite/abc')).toBe(true);
    expect(servedOnLegacyHost('/invite')).toBe(false);
    expect(servedOnLegacyHost('/invites/abc')).toBe(false);
  });

  it('still serves the universal-links file, and the app still claims the host', async () => {
    const file = await proxy(new NextRequest(`https://${LEGACY_SITE_HOST}${AASA_PATH}`));
    expect(file.status).toBe(200);
    expect(file.headers.get('location')).toBeNull();
    expect(UNIVERSAL_LINK_HOSTS).toContain(LEGACY_SITE_HOST);
  });
});
