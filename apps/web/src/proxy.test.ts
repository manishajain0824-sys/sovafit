import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateSession = vi.fn(() => new Response('session', { status: 200 }));
vi.mock('@/lib/supabase/middleware', () => ({ updateSession: (...args: unknown[]) => updateSession(...(args as [])) }));

const { proxy, config, LEGACY_REDIRECT_CACHE } = await import('./proxy');

beforeEach(() => updateSession.mockClear());

describe('proxy: old address', () => {
  it.each([
    ['https://staging.sovafit.app/', 'https://sovafit.app/'],
    ['https://staging.sovafit.app/sign-in', 'https://sovafit.app/sign-in'],
    ['https://staging.sovafit.app/invite/tok_123', 'https://sovafit.app/invite/tok_123'],
    [
      'https://staging.sovafit.app/auth/confirm?token_hash=abc&type=recovery&next=/set-password',
      'https://sovafit.app/auth/confirm?token_hash=abc&type=recovery&next=/set-password',
    ],
    ['https://staging.sovafit.app/privacy', 'https://sovafit.app/privacy'],
    ['https://staging.sovafit.app/terms', 'https://sovafit.app/terms'],
  ])('%s → 301 %s', async (from, to) => {
    const res = await proxy(new NextRequest(from));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(to);
    expect(res.headers.get('cache-control')).toBe(LEGACY_REDIRECT_CACHE);
    expect(updateSession).not.toHaveBeenCalled();
  });
});

describe('proxy: the site itself', () => {
  it('runs the session check on the root domain', async () => {
    const res = await proxy(new NextRequest('https://sovafit.app/clients'));
    expect(res.status).toBe(200);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it('serves the root domain home page instead of redirecting it away', async () => {
    const res = await proxy(new NextRequest('https://sovafit.app/'));
    expect(res.headers.get('location')).toBeNull();
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it('lets the public legal pages through without a session', async () => {
    for (const path of ['/privacy', '/terms']) {
      const res = await proxy(new NextRequest(`https://sovafit.app${path}`));
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-middleware-next')).toBe('1');
    }
    expect(updateSession).not.toHaveBeenCalled();
  });

  it('still needs a session for look-alike legal paths', async () => {
    await proxy(new NextRequest('https://sovafit.app/privacy-x'));
    await proxy(new NextRequest('https://sovafit.app/terms/x'));
    expect(updateSession).toHaveBeenCalledTimes(2);
  });

  it('leaves local development alone', async () => {
    await proxy(new NextRequest('http://localhost:3000/sign-in'));
    expect(updateSession).toHaveBeenCalledTimes(1);
  });
});

describe('proxy matcher', () => {
  const matches = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));
  it('covers pages, including the legal pages (so the old address redirects them)', () => {
    for (const p of ['/', '/sign-in', '/privacy', '/terms', '/invite/x', '/auth/confirm']) expect(matches(p)).toBe(true);
  });
  it('skips static files and icons', () => {
    for (const p of ['/_next/static/a.js', '/_next/image', '/favicon.ico', '/icon.svg', '/apple-icon.png']) {
      expect(matches(p)).toBe(false);
    }
  });
});
