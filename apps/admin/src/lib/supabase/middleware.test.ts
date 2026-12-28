import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js';

const getUser = vi.fn();
const getAuthenticatorAssuranceLevel = vi.fn();
type CookieOpts = { cookies: { setAll: (c: { name: string; value: string; options: Record<string, unknown> }[]) => void } };
let opts: CookieOpts | null = null;
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, o: CookieOpts) => {
    opts = o;
    return { auth: { getUser, mfa: { getAuthenticatorAssuranceLevel } } };
  },
}));
vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_unit_test');

import { updateSession } from './middleware';

const SITE = 'https://admin.test';
const page = (path: string) => new NextRequest(`${SITE}${path}`, { headers: { accept: 'text/html' } });
const down = (status: number) => new AuthRetryableFetchError('fetch failed', status);

beforeEach(() => {
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'a1' } }, error: null });
  getAuthenticatorAssuranceLevel.mockReset().mockResolvedValue({ data: { currentLevel: 'aal2' }, error: null });
});

describe('updateSession', () => {
  it('lets a two-step session through, sends a password-only one to /mfa and a signed-out visitor to /sign-in', async () => {
    expect((await updateSession(page('/overview'))).headers.get('x-middleware-next')).toBe('1');
    getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: 'aal1' }, error: null });
    expect((await updateSession(page('/overview'))).headers.get('location')).toBe(`${SITE}/mfa`);
    getUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
    expect((await updateSession(page('/overview'))).headers.get('location')).toBe(`${SITE}/sign-in`);
  });
  it('Supabase Auth out of reach: the try-again page at the same address, never /sign-in and never the page', async () => {
    for (const status of [0, 503]) {
      getUser.mockResolvedValue({ data: { user: null }, error: down(status) });
      for (const path of ['/overview', '/mfa']) {
        const res = await updateSession(page(path));
        expect(res.headers.get('location')).toBeNull();
        expect(res.headers.get('x-middleware-rewrite')).toBe(`${SITE}/unavailable`);
      }
      const other = await updateSession(new NextRequest(`${SITE}/overview`, { method: 'POST' }));
      expect(other.status).toBe(503);
    }
  });
  it('the two-step level out of reach: shut too, not /mfa', async () => {
    getAuthenticatorAssuranceLevel.mockResolvedValue({ data: null, error: down(0) });
    const res = await updateSession(page('/overview'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${SITE}/unavailable`);
  });
  it('out of reach just after a renewal: the new session is kept with the pieces it no longer needs emptied, and nobody is signed out', async () => {
    getUser.mockImplementation(() => {
      opts!.cookies.setAll([{ name: 'sb-a', value: 'fresh', options: { path: '/' } }, { name: 'sb-b', value: '', options: { path: '/', maxAge: 0 } }]);
      return Promise.resolve({ data: { user: null }, error: down(503) });
    });
    for (const r of [page('/overview'), new NextRequest(`${SITE}/overview`, { method: 'POST' })]) {
      expect((await updateSession(r)).cookies.getAll().map((c) => [c.name, c.value])).toEqual([['sb-a', 'fresh'], ['sb-b', '']]);
    }
    getUser.mockImplementation(() => {
      opts!.cookies.setAll([{ name: 'sb-a', value: '', options: { path: '/', maxAge: 0 } }]);
      return Promise.resolve({ data: { user: null }, error: down(503) });
    });
    for (const r of [page('/overview'), new NextRequest(`${SITE}/overview`, { method: 'POST' })]) expect((await updateSession(r)).cookies.getAll()).toEqual([]);
  });
  it('leaves public pages and signing out alone', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: down(0) });
    for (const path of ['/sign-in', '/not-authorised', '/auth/sign-out']) expect((await updateSession(page(path))).headers.get('x-middleware-next')).toBe('1');
  });
});
