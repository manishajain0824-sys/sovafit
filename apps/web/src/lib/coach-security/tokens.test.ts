import { describe, expect, it, vi } from 'vitest';
import { generateRecoveryCodes, hashRecoveryCode, normaliseRecoveryCode, RECOVERY_CODE_COUNT, recoveryCodesText } from './recovery-codes';
import { hmacHex, signToken, usableSecret, verifyToken } from './signing';
import { FRESH_PROOF_SECONDS, freshProofToken, readFreshProof, readSessionStep, readTrustedDevice, securityCookieOptions, sessionStepToken, TRUSTED_DEVICE_SECONDS, trustedDeviceToken } from './tokens';
import { TURNSTILE_TEST_SECRET_KEY, checkHuman, hostnameOf, verifyTurnstile } from './turnstile';
import { deviceLabel } from './device-label';

const SECRET = 'test-secret-that-is-long-enough-1234567890';
const OTHER = 'another-secret-that-is-long-enough-0987654321';

describe('signed tokens', () => {
  it('round-trips a payload', async () => {
    const t = await signToken(SECRET, { a: 1, b: 'x' });
    expect(await verifyToken(SECRET, t)).toEqual({ a: 1, b: 'x' });
  });
  it('refuses another secret, a changed payload, a changed signature and junk', async () => {
    const t = await signToken(SECRET, { uid: 'u1' });
    expect(await verifyToken(OTHER, t)).toBeNull();
    const [body, sig] = t.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ uid: 'u2' })).toString('base64url');
    expect(await verifyToken(SECRET, `${forged}.${sig}`)).toBeNull();
    expect(await verifyToken(SECRET, `${body}.${sig.slice(0, -2)}AA`)).toBeNull();
    for (const junk of ['', '.', 'abc', 'a.b.c', `${body}.`, `${body}.!!`, undefined, null]) expect(await verifyToken(SECRET, junk)).toBeNull();
  });
  it('needs a 32+ character secret', () => {
    expect(usableSecret(undefined)).toBe(false);
    expect(usableSecret('short')).toBe(false);
    expect(usableSecret(SECRET)).toBe(true);
  });
});

describe('trusted-device cookie', () => {
  it('carries user, epoch and a 30-day expiry', async () => {
    const t = await trustedDeviceToken(SECRET, 'u1', 3, 1000);
    expect(await readTrustedDevice(SECRET, t)).toEqual({ k: 'td', uid: 'u1', ep: 3, exp: 1000 + TRUSTED_DEVICE_SECONDS });
  });
  it('is not accepted as a session-step cookie, nor the other way round', async () => {
    const td = await trustedDeviceToken(SECRET, 'u1', 3);
    const ss = await sessionStepToken(SECRET, 'u1', 's1', 'verified');
    expect(await readSessionStep(SECRET, td)).toBeNull();
    expect(await readTrustedDevice(SECRET, ss)).toBeNull();
  });
  it('a forged epoch fails the signature', async () => {
    const t = await trustedDeviceToken(SECRET, 'u1', 3);
    const [, sig] = t.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ k: 'td', uid: 'u1', ep: 4, exp: 9e9 })).toString('base64url');
    expect(await readTrustedDevice(SECRET, `${forged}.${sig}`)).toBeNull();
  });
  it('is HttpOnly, SameSite=Lax and Secure except on localhost', () => {
    expect(securityCookieOptions(10, 'staging.sovafit.app')).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 10 });
    expect(securityCookieOptions(10, 'localhost:3000').secure).toBe(false);
    expect(securityCookieOptions(10, 'localhost.evil.com').secure).toBe(true);
  });
});

describe('session-step cookie', () => {
  it('binds user, session id and kind', async () => {
    const t = await sessionStepToken(SECRET, 'u1', 's1', 'recovery', 50);
    expect(await readSessionStep(SECRET, t)).toMatchObject({ uid: 'u1', sid: 's1', kind: 'recovery' });
  });
  it('rejects an unknown kind even when signed', async () => {
    expect(await readSessionStep(SECRET, await signToken(SECRET, { k: 'ss', uid: 'u1', sid: 's1', kind: 'admin', exp: 9e9 }))).toBeNull();
  });
});

describe('recovery codes', () => {
  it('makes 10 different codes like "k7f2-9xqm" without look-alike letters', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    for (const c of codes) expect(c).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
  });
  it('accepts what people type: capitals, spaces, no dash', () => {
    expect(normaliseRecoveryCode(' K7F2 9XQM ')).toBe('k7f29xqm');
    expect(normaliseRecoveryCode('k7f2-9xqm')).toBe('k7f29xqm');
    expect(normaliseRecoveryCode('k7f2-9xq')).toBeNull();
    expect(normaliseRecoveryCode("k7f2-9xq'")).toBeNull();
  });
  it('hashes with the pepper and the user id, so the same code differs per user and per pepper', async () => {
    const a = await hashRecoveryCode(SECRET, 'u1', 'k7f2-9xqm');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashRecoveryCode(SECRET, 'u1', 'K7F2 9XQM')).toBe(a);
    expect(await hashRecoveryCode(SECRET, 'u2', 'k7f2-9xqm')).not.toBe(a);
    expect(await hashRecoveryCode(OTHER, 'u1', 'k7f2-9xqm')).not.toBe(a);
    expect(a).toBe(await hmacHex(SECRET, 'u1:k7f29xqm'));
  });
  it('the download lists every code', () => {
    const text = recoveryCodesText(['aaaa-bbbb', 'cccc-dddd'], 'coach@example.com');
    expect(text).toContain('Account: coach@example.com');
    expect(text).toContain('aaaa-bbbb\ncccc-dddd');
  });
});

describe('Turnstile', () => {
  const ok = (body: unknown) => vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200 })));
  const E = { hostname: 'staging.sovafit.app', action: 'sign_in' } as const;
  const good = { success: true, hostname: 'staging.sovafit.app', action: 'sign_in' };
  it('asks Cloudflare and trusts only success: true on this site for this form', async () => {
    const f = ok(good);
    expect(await verifyTurnstile('tok', '1.2.3.4', E, { secret: 'sec', production: true }, f)).toBe(true);
    const sent = (f.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
    expect(Object.fromEntries(sent)).toEqual({ secret: 'sec', response: 'tok', remoteip: '1.2.3.4' });
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, ok({ ...good, success: false }))).toBe(false);
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, ok({ ...good, success: 'yes' }))).toBe(false);
  });
  it('refuses a token made on another site or for the other form', async () => {
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, ok({ ...good, hostname: 'evil.example' }))).toBe(false);
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, ok({ ...good, action: 'forgot_password' }))).toBe(false);
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, ok({ success: true }))).toBe(false);
  });
  it("Cloudflare's test secret skips the site and form checks (its answers are dummies), on localhost only", async () => {
    const local = { hostname: 'localhost', action: 'sign_in' } as const;
    expect(await verifyTurnstile('tok', null, local, { secret: TURNSTILE_TEST_SECRET_KEY, production: true }, ok({ success: true, hostname: 'example.com' }))).toBe(true);
    expect(await verifyTurnstile('tok', null, local, { secret: TURNSTILE_TEST_SECRET_KEY, production: false }, ok({ success: true }))).toBe(true);
  });
  it('a production build on a real site refuses the test secret (a misconfigured staging fails closed)', async () => {
    const f = ok({ success: true });
    expect(await verifyTurnstile('tok', null, E, { secret: TURNSTILE_TEST_SECRET_KEY, production: true }, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it('compares hostnames without the port', () => {
    expect(hostnameOf('Staging.Sovafit.app:443')).toBe('staging.sovafit.app');
    expect(hostnameOf(null)).toBeNull();
  });
  it('refuses a missing token and network failures', async () => {
    expect(await verifyTurnstile('', null, E, { secret: 'sec', production: true }, ok(good))).toBe(false);
    expect(await verifyTurnstile(null, null, E, { secret: 'sec', production: true }, ok(good))).toBe(false);
    const broken = vi.fn(() => Promise.reject(new Error('offline')));
    expect(await verifyTurnstile('tok', null, E, { secret: 'sec', production: true }, broken)).toBe(false);
  });
  it('without a secret: allowed in development, refused in a production build', async () => {
    expect(await verifyTurnstile('x', null, E, { secret: undefined, production: false })).toBe(true);
    expect(await verifyTurnstile('x', null, E, { secret: undefined, production: true })).toBe(false);
  });
});

describe('deviceLabel', () => {
  it('names common devices', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceLabel('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)')).toBe('iPad');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows PC');
    expect(deviceLabel(null)).toBe('This device');
  });
});

import { coachNextPath } from './next-path';

describe('coachNextPath', () => {
  it('keeps a coach page with its query', () => {
    expect(coachNextPath('/clients/abc?tab=training')).toBe('/clients/abc?tab=training');
    expect(coachNextPath('/set-password')).toBe('/set-password');
  });
  it('refuses other sites, odd input and the sign-in pages', () => {
    for (const bad of [null, '', 'https://evil.com', '//evil.com', '/\t/evil.com', 'clients', '/security/verify', '/auth/sign-out', '/sign-in']) {
      expect(coachNextPath(bad)).toBe('/home');
    }
  });
  it.each([
    '/.//x.test', '/././/x.test', '/a/..//x.test', '/a/b/../..//x.test/y?z=1', '/%2e//x.test', '/%2E//x.test', '/a/%2e%2e//x.test', '/a/.%2e//x.test',
    '/.\\/x.test', '/.\\\\x.test', '/\\x.test', '/\\/x.test', '/./\\x.test', '/a/..\\/x.test', '/%2e\\\\x.test', '/.\t//x.test', '/.\n/\r/x.test', '/.///x.test',
    '/..//security/verify', '/.//caltracker.invalid/clients',
  ])('more odd input: %j', (next) => {
    expect(coachNextPath(next)).toBe('/home');
  });
  it('what it gives back is always a page of this site, also read a second time', () => {
    const parts = ['/', '//', '.', '..', '%2e', '%2E%2e', '\\', '\t', 'x.test', '@', ':', '?', '#', 'clients', '%2f', '%5c'];
    for (const a of parts) for (const b of parts) for (const c of parts) for (const d of parts) {
      const to = coachNextPath(`/${a}${b}${c}${d}`);
      expect(to).toMatch(/^\/(?![/\\])/);
      expect(new URL(to, 'https://coach.test').origin).toBe('https://coach.test');
    }
  }, 30_000); // 65,536 addresses: about 7.5 s on a busy CI runner
  it('keeps double slashes and encoded signs further on', () => {
    expect(coachNextPath('/clients//abc?u=//x')).toBe('/clients//abc?u=//x');
    expect(coachNextPath('/clients/../library')).toBe('/library');
  });
});

import { sessionClaims } from './server';

describe('sessionClaims', () => {
  it('a bare-string amr entry gets no fresh time (0), so it can never outlast a sign-out-everywhere', () => {
    expect(sessionClaims({ sub: 'u1', iat: 9_999_999_999, amr: ['password'] } as never)?.amr).toEqual([{ method: 'password', timestamp: 0 }]);
  });
});

describe('checkHuman (Turnstile before Supabase Auth)', () => {
  const E = { hostname: 'coach.sovafit.app', action: 'sign_in' } as const;
  it('checks with Cloudflare itself while Supabase CAPTCHA is off, and passes nothing on', async () => {
    const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ success: true, hostname: 'coach.sovafit.app', action: 'sign_in' }))));
    expect(await checkHuman('tok', null, E, { secret: 'sec', production: true }, f)).toEqual({ ok: true, captchaToken: undefined });
    expect(f).toHaveBeenCalledOnce();
  });
  it('with Supabase CAPTCHA on, leaves the (single-use) token unspent for Supabase Auth to check', async () => {
    const f = vi.fn();
    expect(await checkHuman('tok', null, E, { secret: 'sec', production: true, supabaseChecks: true }, f)).toEqual({ ok: true, captchaToken: 'tok' });
    expect(f).not.toHaveBeenCalled();
    expect(await checkHuman('', null, E, { secret: 'sec', production: true, supabaseChecks: true }, f)).toEqual({ ok: false });
    expect(await checkHuman(undefined, null, E, { secret: 'sec', production: true, supabaseChecks: true }, f)).toEqual({ ok: false });
  });
});

describe('fresh-proof cookie (10 minutes after the server checked a code or passkey)', () => {
  it('counts for this user and session, for 10 minutes', async () => {
    const t = await freshProofToken(SECRET, 'u1', 's1', 1000);
    expect(await readFreshProof(SECRET, t, 'u1', 's1', 1000 + FRESH_PROOF_SECONDS - 1)).toMatchObject({ uid: 'u1', sid: 's1' });
    expect(await readFreshProof(SECRET, t, 'u1', 's1', 1000 + FRESH_PROOF_SECONDS)).toBeNull();
  });
  it('not for another session or user, another secret, or another kind of cookie', async () => {
    const t = await freshProofToken(SECRET, 'u1', 's1', 1000);
    expect(await readFreshProof(SECRET, t, 'u1', 's2', 1001)).toBeNull();
    expect(await readFreshProof(SECRET, t, 'u2', 's1', 1001)).toBeNull();
    expect(await readFreshProof(OTHER, t, 'u1', 's1', 1001)).toBeNull();
    const ss = await sessionStepToken(SECRET, 'u1', 's1', 'checked', 1000);
    expect(await readFreshProof(SECRET, ss, 'u1', 's1', 1001)).toBeNull();
  });
});
