import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { TURNSTILE_TEST_SECRET_KEY, TURNSTILE_VERIFY_URL, checkHuman, hostnameOf, verifyTurnstile, type TurnstileEnv } from './turnstile';

const EXPECT = { hostname: 'admin.sovafit.app', action: 'admin_sign_in' } as const;
const prod: TurnstileEnv = { secret: 'real-secret', production: true };
const answer = (body: unknown, ok = true) => vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response)) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const good = { success: true, hostname: 'admin.sovafit.app', action: 'admin_sign_in' };

describe('verifyTurnstile', () => {
  it('without a secret: allowed in development, refused in a production build (fails closed)', async () => {
    const f = answer(good);
    expect(await verifyTurnstile('t', null, EXPECT, { secret: undefined, production: false }, f)).toBe(true);
    expect(await verifyTurnstile('t', null, EXPECT, { secret: undefined, production: true }, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('accepts a good token made on this site for this form, and sends the secret, token and ip to Cloudflare', async () => {
    const f = answer(good);
    expect(await verifyTurnstile('tok', '1.2.3.4', EXPECT, prod, f)).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, { method: string; body: URLSearchParams }];
    expect(url).toBe(TURNSTILE_VERIFY_URL);
    expect(init.method).toBe('POST');
    expect(Object.fromEntries(init.body)).toEqual({ secret: 'real-secret', response: 'tok', remoteip: '1.2.3.4' });
  });

  it('refuses a token from another site or another form', async () => {
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer({ ...good, hostname: 'coach.sovafit.app' }))).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer({ ...good, action: 'coach_sign_in' }))).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer({ success: true }))).toBe(false);
  });

  it('a null hostname skips only the site check, not the action', async () => {
    const e = { hostname: null, action: 'admin_sign_in' } as const;
    expect(await verifyTurnstile('t', null, e, prod, answer({ success: true, hostname: 'x', action: 'admin_sign_in' }))).toBe(true);
    expect(await verifyTurnstile('t', null, e, prod, answer({ success: true, hostname: 'x', action: 'other' }))).toBe(false);
  });

  it('refuses success that is not exactly true, a failed Cloudflare call, a throw and a timeout', async () => {
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer({ ...good, success: 'true' }))).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer({ ...good, success: false }))).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, prod, answer(good, false))).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, prod, () => Promise.reject(new Error('net')))).toBe(false);
  });

  it('refuses a missing, non-string, empty or oversized token without calling Cloudflare', async () => {
    const f = answer(good);
    for (const t of [undefined, null, 5, '', 'x'.repeat(2049)]) expect(await verifyTurnstile(t, null, EXPECT, prod, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(await verifyTurnstile('x'.repeat(2048), null, EXPECT, prod, f)).toBe(true);
  });

  it('Cloudflare\'s always-pass test secret: fine on localhost, refused on a real site in production, dummy host/action ignored', async () => {
    const env: TurnstileEnv = { secret: TURNSTILE_TEST_SECRET_KEY, production: true };
    const dummy = answer({ success: true, hostname: 'example.com', action: 'test' });
    expect(await verifyTurnstile('t', null, { hostname: 'localhost', action: 'admin_sign_in' }, env, dummy)).toBe(true);
    expect(await verifyTurnstile('t', null, { hostname: '127.0.0.1', action: 'admin_sign_in' }, env, dummy)).toBe(true);
    expect(await verifyTurnstile('t', null, EXPECT, env, dummy)).toBe(false);
    expect(await verifyTurnstile('t', null, EXPECT, { ...env, production: false }, dummy)).toBe(true);
  });
});

describe('checkHuman', () => {
  it('Cloudflare mode: ok with no captcha token for Supabase, or not ok', async () => {
    expect(await checkHuman('t', null, EXPECT, prod, answer(good))).toEqual({ ok: true, captchaToken: undefined });
    expect(await checkHuman('t', null, EXPECT, prod, answer({ success: false }))).toEqual({ ok: false });
  });

  it('Supabase mode: passes the token on unspent (no Cloudflare call), but only a sane one', async () => {
    const f = answer(good);
    const env: TurnstileEnv = { ...prod, supabaseChecks: true };
    expect(await checkHuman('tok', null, EXPECT, env, f)).toEqual({ ok: true, captchaToken: 'tok' });
    for (const t of [undefined, '', 7, 'x'.repeat(2049)]) expect(await checkHuman(t, null, EXPECT, env, f)).toEqual({ ok: false });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('hostnameOf', () => {
  it('drops the port and lowercases; empty is null', () => {
    expect(hostnameOf('Staging.Sovafit.app:443')).toBe('staging.sovafit.app');
    expect(hostnameOf('localhost:3001')).toBe('localhost');
    expect(hostnameOf(null)).toBeNull();
    expect(hostnameOf('')).toBeNull();
  });
});
