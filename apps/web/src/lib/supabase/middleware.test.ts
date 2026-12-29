import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// The proxy runs before every page. It refreshes the session and checks it with getClaims (verified locally against
// the project's public signing key) instead of a getUser network call to Supabase Auth.
const getClaims = vi.fn();
const getUser = vi.fn();
type CookieOpts = { cookies: { setAll: (c: Array<{ name: string; value: string; options: Record<string, unknown> }>) => void } };
let opts: CookieOpts | null = null;
let usedKey = '';
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, key: string, o: CookieOpts) => {
    opts = o;
    usedKey = key;
    return { auth: { getClaims, getUser } };
  },
}));
/** getClaims refreshing an expired session: the library hands the new tokens to setAll, as @supabase/ssr does. */
const refreshThen = (result: unknown) => () => {
  opts!.cookies.setAll([{ name: 'sb-test-auth-token', value: 'fresh', options: { path: '/', httpOnly: true } }]);
  return Promise.resolve(result);
};

import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { updateSession } from './middleware';
import { SESSION_STEP_COOKIE, sessionStepToken } from '@/lib/coach-security/tokens';

vi.stubEnv('TRUSTED_DEVICE_SECRET', 'unit-test-secret-unit-test-secret-1234');
// Both set, as during the move to the new API keys (docs/runbooks/supabase-api-keys.md): the publishable key wins.
vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_unit_test');
vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'legacy-anon');

let checkedCookie = '';
const req = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, 'https://caltracker.test'), { headers: { cookie: `${SESSION_STEP_COOKIE}=${checkedCookie}`, ...headers } });
const NOW = Math.floor(Date.now() / 1000);
/** A coach who passed the authenticator code (AAL2). */
const secure = { sub: 'u1', session_id: 's1', aal: 'aal2', amr: [{ method: 'totp', timestamp: NOW }] };
const passwordOnly = { sub: 'u1', session_id: 's1', aal: 'aal1', amr: [{ method: 'password', timestamp: NOW }] };

beforeEach(async () => {
  // The secure session below passed the method check in this session.
  checkedCookie = await sessionStepToken('unit-test-secret-unit-test-secret-1234', 'u1', 's1', 'checked');
  getClaims.mockReset();
  getUser.mockReset();
});

describe('updateSession', () => {
  it('lets a signed-in coach through without a getUser call', async () => {
    getClaims.mockResolvedValue({ data: { claims: secure }, error: null });
    const res = await updateSession(req('/workouts'));
    expect(res.headers.get('location')).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
  });
  it('talks to Supabase with the publishable key when it is set (not the legacy anon key)', async () => {
    getClaims.mockResolvedValue({ data: { claims: secure }, error: null });
    await updateSession(req('/workouts'));
    expect(usedKey).toBe('sb_publishable_unit_test');
  });
  it('sends a visitor without a valid session to /sign-in', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('invalid JWT') });
    const res = await updateSession(req('/workouts?x=1'));
    expect(res.headers.get('location')).toBe('https://caltracker.test/sign-in?next=%2Fworkouts%3Fx%3D1');
    // Nothing to come back to: the two pages everyone lands on, and anything that isn't a page being opened.
    for (const path of ['/', '/home']) expect((await updateSession(req(path))).headers.get('location')).toBe('https://caltracker.test/sign-in');
    const post = new NextRequest('https://caltracker.test/workouts', { method: 'POST' });
    expect((await updateSession(post)).headers.get('location')).toBe('https://caltracker.test/sign-in');
  });
  describe('Supabase Auth out of reach (a dropped connection, a server error)', () => {
    const page = { accept: 'text/html,application/xhtml+xml' };
    beforeEach(() => getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError('fetch failed', 503) }));
    it('shows the try-again page at the same address: not /sign-in, and never the page itself', async () => {
      for (const path of ['/clients/abc?tab=x', '/security/verify', '/set-password', '/home']) {
        const res = await updateSession(req(path, page));
        expect(res.headers.get('location'), path).toBeNull();
        expect(res.headers.get('x-middleware-rewrite'), path).toBe('https://caltracker.test/unavailable');
        expect(res.headers.get('cache-control'), path).toBe('no-store');
      }
    });
    it('answers 503 to everything that isn\'t a page load (in-app navigation, a server action, /api/vouch)', async () => {
      for (const r of [req('/clients'), req('/clients', { 'next-action': 'abc123' }), new NextRequest('https://caltracker.test/api/vouch', { method: 'POST', headers: page })]) {
        const res = await updateSession(r);
        expect(res.status).toBe(503);
        expect(res.headers.get('x-middleware-next')).toBeNull();
        expect(res.headers.get('location')).toBeNull();
      }
    });
    it('keeps a session renewed just before the failure, with the pieces it no longer needs emptied', async () => {
      getClaims.mockImplementation(() => {
        opts!.cookies.setAll([
          { name: 'sb-test-auth-token.0', value: 'fresh', options: { path: '/' } },
          { name: 'sb-test-auth-token.1', value: '', options: { path: '/', maxAge: 0 } },
        ]);
        return Promise.resolve({ data: null, error: new AuthRetryableFetchError('fetch failed', 503) });
      });
      for (const r of [req('/clients', page), req('/clients')]) {
        const res = await updateSession(r);
        expect(res.cookies.getAll().map((c) => [c.name, c.value])).toEqual([['sb-test-auth-token.0', 'fresh'], ['sb-test-auth-token.1', '']]);
        expect(res.cookies.get('sb-test-auth-token.1')).toMatchObject({ maxAge: 0 });
        expect(res.cookies.get('sb-test-auth-token.0')).toMatchObject({ secure: true, sameSite: 'lax' });
        expect(res.headers.get('cache-control')).toBe('no-store');
      }
    });
    it('never signs anybody out: a session that was only emptied stays', async () => {
      getClaims.mockImplementation(() => {
        opts!.cookies.setAll(['.0', '.1'].map((n) => ({ name: `sb-test-auth-token${n}`, value: '', options: { path: '/', maxAge: 0 } })));
        return Promise.resolve({ data: null, error: new AuthRetryableFetchError('fetch failed', 503) });
      });
      for (const r of [req('/clients', page), req('/clients')]) expect((await updateSession(r)).cookies.getAll()).toEqual([]);
    });
    it('leaves public pages and signing out alone', async () => {
      for (const path of ['/sign-in', '/forgot-password', '/invite/abc', '/auth/confirm']) {
        expect((await updateSession(req(path, page))).headers.get('x-middleware-next'), path).toBe('1');
      }
      const out = new NextRequest('https://caltracker.test/auth/sign-out', { method: 'POST', headers: page });
      expect((await updateSession(out)).headers.get('x-middleware-next')).toBe('1');
    });
  });
  it('leaves public pages open', async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const res = await updateSession(req('/invite/abc'));
    expect(res.headers.get('location')).toBeNull();
    // A client's reset email lands here without a session (app/app/reset).
    expect((await updateSession(req('/app/reset?token_hash=x'))).headers.get('location')).toBeNull();
  });

  it('passes refreshed session cookies on to the page', async () => {
    getClaims.mockImplementation(refreshThen({ data: { claims: secure }, error: null }));
    const res = await updateSession(req('/workouts'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.cookies.get('sb-test-auth-token')?.value).toBe('fresh');
  });
  it('writes the session cookies Secure, SameSite=Lax and for 30 days (not @supabase/ssr\'s 400)', async () => {
    getClaims.mockImplementation(refreshThen({ data: { claims: secure }, error: null }));
    const res = await updateSession(req('/workouts'));
    const c = res.cookies.get('sb-test-auth-token');
    expect(c).toMatchObject({ secure: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 });
  });
  it('keeps the refreshed cookies on the sign-in redirect too', async () => {
    getClaims.mockImplementation(refreshThen({ data: null, error: new Error('refresh token revoked') }));
    const res = await updateSession(req('/workouts'));
    expect(res.headers.get('location')).toBe('https://caltracker.test/sign-in?next=%2Fworkouts');
    expect(res.cookies.get('sb-test-auth-token')?.value).toBe('fresh');
  });

  // Coach sign-in security: the quick check without the database (requireCoach applies the full rule).
  it('sends an authenticator-code session without the method check to /security', async () => {
    checkedCookie = '';
    getClaims.mockResolvedValue({ data: { claims: secure }, error: null });
    const res = await updateSession(req('/home'));
    expect(res.headers.get('location')).toBe('https://caltracker.test/security?next=%2Fhome');
  });
  it('sends a password-only session to /security, remembering where it was going', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    const res = await updateSession(req('/clients/abc?tab=x'));
    expect(res.headers.get('location')).toBe('https://caltracker.test/security?next=%2Fclients%2Fabc%3Ftab%3Dx');
  });
  it('sends an unchecked passkey sign-in to /security too', async () => {
    checkedCookie = '';
    getClaims.mockResolvedValue({ data: { claims: { ...passwordOnly, amr: [{ method: 'passkey', timestamp: NOW }] } }, error: null });
    const res = await updateSession(req('/home'));
    expect(res.headers.get('location')).toBe('https://caltracker.test/security?next=%2Fhome');
  });
  it('lets a password-only session open the sign-in, security, set-password and not-a-coach pages', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    for (const path of ['/security', '/security/verify', '/security/setup', '/set-password', '/not-a-coach', '/sign-in', '/invite/abc', '/app/reset']) {
      const res = await updateSession(req(path));
      expect(res.headers.get('location'), path).toBeNull();
    }
  });
  it('leaves server actions to requireCoach (no redirect of the POST)', async () => {
    getClaims.mockResolvedValue({ data: { claims: passwordOnly }, error: null });
    const res = await updateSession(req('/clients', { 'next-action': 'abc123' }));
    expect(res.headers.get('location')).toBeNull();
  });
});
