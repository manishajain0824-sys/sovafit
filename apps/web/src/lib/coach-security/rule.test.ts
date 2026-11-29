import { describe, expect, it } from 'vitest';
import { decide, lastAuthAt, linkSignInFresh, notSecureRoute, plausiblySecure, recentlyProven, routeFor, type SecurityFacts } from './rule';
import type { SessionStep, TrustedDevice } from './tokens';

const NOW = 1_800_000_000;
const base: SecurityFacts = {
  userId: 'u1',
  sessionId: 's1',
  aal: 'aal1',
  amr: [{ method: 'password', timestamp: NOW - 60 }],
  deviceEpoch: 2,
  epochAt: null,
  codesSaved: true,
  trustedDevice: null,
  sessionStep: null,
  nowSeconds: NOW,
};
const facts = (over: Partial<SecurityFacts>): SecurityFacts => ({ ...base, ...over });
const td = (over: Partial<TrustedDevice> = {}): TrustedDevice => ({ k: 'td', uid: 'u1', ep: 2, exp: NOW + 1000, ...over });
const step = (kind: SessionStep['kind'], over: Partial<SessionStep> = {}): SessionStep => ({ k: 'ss', uid: 'u1', sid: 's1', kind, exp: NOW + 1000, ...over });
const totpSession = { aal: 'aal2', amr: [{ method: 'totp', timestamp: NOW - 30 }, { method: 'password', timestamp: NOW - 60 }] };
const passkeySession = { amr: [{ method: 'passkey', timestamp: NOW - 30 }] };

describe('decide: the "secure session" rule', () => {
  it('a password alone is never secure', () => {
    expect(decide(base)).toEqual({ kind: 'not_secure' });
  });

  it('the authenticator code (AAL2 with totp) is secure once the code step checked it', () => {
    expect(decide(facts({ ...totpSession, sessionStep: step('checked') }))).toEqual({ kind: 'secure', via: 'totp' });
  });
  it('an AAL2 code session the site never checked goes back to the code step, not the method check', () => {
    // Someone with the password can send code guesses straight to Supabase Auth (no lock-out there). Only the site's
    // code step (verifyCode: 5 tries, then 15 minutes) may turn a code into a secure session.
    expect(decide(facts(totpSession))).toEqual({ kind: 'not_secure' });
  });
  it('aal2 without a totp entry (some other factor) does not count as the authenticator', () => {
    expect(decide(facts({ aal: 'aal2' }))).toEqual({ kind: 'not_secure' });
  });

  it('a passkey sign-in must pass the method check first', () => {
    expect(decide(facts(passkeySession))).toEqual({ kind: 'method_check' });
    expect(decide(facts({ ...passkeySession, sessionStep: step('checked') }))).toEqual({ kind: 'secure', via: 'passkey' });
  });
  it('a method check from another session or user, or an expired one, does not carry over', () => {
    expect(decide(facts({ ...passkeySession, sessionStep: step('checked', { sid: 's2' }) }))).toEqual({ kind: 'method_check' });
    expect(decide(facts({ ...passkeySession, sessionStep: step('checked', { uid: 'u2' }) }))).toEqual({ kind: 'method_check' });
    expect(decide(facts({ ...passkeySession, sessionStep: step('checked', { exp: NOW - 1 }) }))).toEqual({ kind: 'method_check' });
    expect(decide(facts({ ...totpSession, sessionStep: step('checked', { exp: NOW - 1 }) }))).toEqual({ kind: 'not_secure' });
  });
  it('a "checked" session-step cookie does not make a password session secure', () => {
    expect(decide(facts({ sessionStep: step('checked') }))).toEqual({ kind: 'not_secure' });
  });

  it('a recovery code: only the new set-up is allowed, whatever else the session has', () => {
    expect(decide(facts({ sessionStep: step('recovery') }))).toEqual({ kind: 'recovery_setup' });
    expect(decide(facts({ ...totpSession, sessionStep: step('recovery') }))).toEqual({ kind: 'recovery_setup' });
    expect(decide(facts({ sessionStep: step('recovery'), trustedDevice: td() }))).toEqual({ kind: 'recovery_setup' });
  });
  it('a finished set-up in this session is secure', () => {
    expect(decide(facts({ sessionStep: step('verified') }))).toEqual({ kind: 'secure', via: 'verified' });
  });

  it('a trusted device for this user and epoch is secure', () => {
    expect(decide(facts({ trustedDevice: td() }))).toEqual({ kind: 'secure', via: 'trusted_device' });
  });
  it('a trusted device stays enough after a step-up code in the same session (no method check detour)', () => {
    expect(decide(facts({ ...totpSession, trustedDevice: td() }))).toEqual({ kind: 'secure', via: 'trusted_device' });
  });
  it('a trusted device stops working after its 30 days, for another user, or after the epoch moves', () => {
    expect(decide(facts({ trustedDevice: td({ exp: NOW }) }))).toEqual({ kind: 'not_secure' });
    expect(decide(facts({ trustedDevice: td({ uid: 'u2' }) }))).toEqual({ kind: 'not_secure' });
    expect(decide(facts({ trustedDevice: td({ ep: 1 }) }))).toEqual({ kind: 'not_secure' });
    expect(decide(facts({ trustedDevice: td({ ep: 3 }) }))).toEqual({ kind: 'not_secure' });
  });

  it('a session signed in before the last sign-out-everywhere / reset is stale', () => {
    const epochAt = NOW - 10.5;
    expect(decide(facts({ ...totpSession, sessionStep: step('checked'), epochAt }))).toEqual({ kind: 'stale' });
    expect(decide(facts({ ...passkeySession, sessionStep: step('checked'), epochAt }))).toEqual({ kind: 'stale' });
    expect(decide(facts({ trustedDevice: td(), epochAt }))).toEqual({ kind: 'stale' });
  });
  it('a sign-in in the same second as the bump, or after it, still counts', () => {
    expect(decide(facts({ ...totpSession, sessionStep: step('checked'), epochAt: NOW - 30.9 }))).toEqual({ kind: 'secure', via: 'totp' });
  });
  it('a code step done before the bump does not count even if the session signed in again later', () => {
    const amr = [{ method: 'password', timestamp: NOW - 5 }, { method: 'totp', timestamp: NOW - 100 }];
    expect(decide(facts({ aal: 'aal2', amr, epochAt: NOW - 50 }))).toEqual({ kind: 'not_secure' });
  });
  it('a recovery code or new password ends every OTHER older session, never the one that made the change', () => {
    const epochAt = NOW - 10;
    expect(decide(facts({ ...totpSession, sessionStep: step('checked'), epochAt, epochKeepSession: 's1' }))).toEqual({ kind: 'secure', via: 'totp' });
    expect(decide(facts({ ...totpSession, sessionStep: step('checked'), epochAt, epochKeepSession: 's9' }))).toEqual({ kind: 'stale' });
    expect(decide(facts({ sessionStep: step('recovery'), epochAt, epochKeepSession: 's1' }))).toEqual({ kind: 'recovery_setup' });
  });
  it('an email-code session step never makes a session secure', () => {
    expect(decide(facts({ sessionStep: step('email') }))).toEqual({ kind: 'not_secure' });
    expect(decide(facts({ ...passkeySession, sessionStep: step('email') }))).toEqual({ kind: 'method_check' });
  });
  it('a session without any amr is treated as stale', () => {
    expect(decide(facts({ amr: [] }))).toEqual({ kind: 'stale' });
  });

  it('secure but recovery codes never saved: back to the set-up', () => {
    expect(decide(facts({ ...totpSession, sessionStep: step('checked'), codesSaved: false }))).toEqual({ kind: 'save_codes' });
    expect(decide(facts({ trustedDevice: td(), codesSaved: false }))).toEqual({ kind: 'save_codes' });
  });
});

describe('routes', () => {
  const hasMethod = (v: boolean) => () => Promise.resolve(v);
  it('not secure: set-up when nothing is set up, else the code step', async () => {
    expect(await routeFor({ kind: 'not_secure' }, hasMethod(false))).toBe('/security/setup');
    expect(await routeFor({ kind: 'not_secure' }, hasMethod(true))).toBe('/security/verify');
    expect(notSecureRoute(true)).toBe('/security/verify');
  });
  it('the other verdicts', async () => {
    expect(await routeFor({ kind: 'secure', via: 'totp' }, hasMethod(true))).toBeNull();
    expect(await routeFor({ kind: 'save_codes' }, hasMethod(true))).toBe('/security/setup');
    expect(await routeFor({ kind: 'recovery_setup' }, hasMethod(true))).toBe('/security/setup');
    expect(await routeFor({ kind: 'method_check' }, hasMethod(true))).toBe('/security/check');
    expect(await routeFor({ kind: 'stale' }, hasMethod(true))).toBe('/security/signed-out');
  });
});

describe('lastAuthAt', () => {
  it('is the newest amr timestamp', () => {
    expect(lastAuthAt([{ method: 'password', timestamp: 5 }, { method: 'totp', timestamp: 9 }])).toBe(9);
    expect(lastAuthAt([])).toBeNull();
  });
});

describe('plausiblySecure (the proxy check without the database)', () => {
  const light = (over: Partial<SecurityFacts>) => {
    const f = facts(over);
    return { userId: f.userId, sessionId: f.sessionId, aal: f.aal, amr: f.amr, trustedDevice: f.trustedDevice, sessionStep: f.sessionStep, nowSeconds: f.nowSeconds };
  };
  it('passes the cases the full rule may accept', () => {
    expect(plausiblySecure(light({ ...totpSession, sessionStep: step('checked') }))).toBe(true);
    expect(plausiblySecure(light({ trustedDevice: td({ ep: 99 }) }))).toBe(true);
    expect(plausiblySecure(light({ ...passkeySession, sessionStep: step('checked') }))).toBe(true);
  });
  it('stops a password alone and an unchecked passkey or code sign-in', () => {
    expect(plausiblySecure(light({}))).toBe(false);
    expect(plausiblySecure(light(passkeySession))).toBe(false);
    expect(plausiblySecure(light(totpSession))).toBe(false);
    expect(plausiblySecure(light({ trustedDevice: td({ uid: 'u2' }) }))).toBe(false);
  });
});

describe('recentlyProven (fresh check before removing a sign-in method)', () => {
  it('counts a passkey or authenticator code within the window', () => {
    expect(recentlyProven([{ method: 'totp', timestamp: NOW - 60 }], NOW)).toBe(true);
    expect(recentlyProven([{ method: 'passkey', timestamp: NOW - 599 }], NOW)).toBe(true);
  });
  it('does not count a password, an old code or a code from the future', () => {
    expect(recentlyProven([{ method: 'password', timestamp: NOW }], NOW)).toBe(false);
    expect(recentlyProven([{ method: 'totp', timestamp: NOW - 601 }], NOW)).toBe(false);
    expect(recentlyProven([{ method: 'totp', timestamp: NOW + 120 }], NOW)).toBe(false);
  });
});

describe('linkSignInFresh (/set-password)', () => {
  it('accepts a session signed in by a reset or invite link (or an email code) in the last 15 minutes', () => {
    for (const method of ['recovery', 'invite', 'otp', 'magiclink', 'email/signup']) {
      expect(linkSignInFresh([{ method: 'password', timestamp: NOW - 3600 }, { method, timestamp: NOW - 60 }], NOW), method).toBe(true);
    }
  });
  it('refuses a password, passkey or code session, and a link sign-in that is too old', () => {
    expect(linkSignInFresh([{ method: 'password', timestamp: NOW }], NOW)).toBe(false);
    expect(linkSignInFresh([{ method: 'totp', timestamp: NOW }], NOW)).toBe(false);
    expect(linkSignInFresh([{ method: 'recovery', timestamp: NOW - 16 * 60 }], NOW)).toBe(false);
  });
});
