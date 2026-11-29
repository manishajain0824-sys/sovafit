import { describe, expect, it } from 'vitest';
import { ADMIN_SESSION_COOKIE_SECONDS, COACH_SESSION_COOKIE_SECONDS, isLocalHost, sessionCookieOptions } from '../../src/auth/session-cookies';

describe('sessionCookieOptions (Supabase session cookies on the websites)', () => {
  it('is Secure and SameSite=Lax on a real host, with our own lifetime instead of 400 days', () => {
    expect(sessionCookieOptions({ path: '/', sameSite: 'lax', httpOnly: false, maxAge: 400 * 86400 }, { host: 'staging.sovafit.app', maxAge: 3600 }))
      .toEqual({ path: '/', sameSite: 'lax', httpOnly: false, maxAge: 3600, secure: true });
  });
  it('keeps a removal a removal (maxAge 0)', () => {
    expect(sessionCookieOptions({ maxAge: 0 }, { host: 'admin.sovafit.app', maxAge: 3600 }).maxAge).toBe(0);
  });
  it('is not Secure on plain-http localhost (dev and CI), so the browser keeps it', () => {
    expect(sessionCookieOptions({}, { host: 'localhost:3300', maxAge: 60 }).secure).toBe(false);
    expect(sessionCookieOptions({}, { host: '127.0.0.1:3000', maxAge: 60 }).secure).toBe(false);
    expect(sessionCookieOptions({}, { host: null, maxAge: 60 }).secure).toBe(true);
  });
  it('never lets a caller turn SameSite off', () => {
    expect(sessionCookieOptions({ sameSite: 'none' }, { host: 'x.test', maxAge: 60 }).sameSite).toBe('lax');
  });
  it('admin sessions are much shorter than coach sessions', () => {
    expect(ADMIN_SESSION_COOKIE_SECONDS).toBe(12 * 3600);
    expect(COACH_SESSION_COOKIE_SECONDS).toBe(30 * 86400);
    expect(isLocalHost('localhost')).toBe(true);
    expect(isLocalHost('localhost.evil.test')).toBe(false);
  });
});
