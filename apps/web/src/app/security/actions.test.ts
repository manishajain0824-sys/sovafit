import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from '@supabase/supabase-js';

// The three code checks of the coach site against a fake Supabase Auth and a fake counter that counts like the
// database's own functions: a wrong code always counts, no answer never does.

let failed = 0;
let locked = false;
const logged: string[] = [];
let duringCheck: (() => void) | null = null;
const store = {
  takeAttempt: () => {
    if (locked) return Promise.resolve(null);
    failed += 1;
    if (failed > 5) {
      locked = true;
      failed = 0;
      return Promise.resolve(null);
    }
    return Promise.resolve(failed);
  },
  giveBackAttempt: vi.fn((_user: string, slot: number) => {
    if (failed === slot) failed = slot - 1;
    return Promise.resolve();
  }),
  noteFailure: (_user: string, kind: string) => {
    logged.push(kind);
    if (failed >= 5) {
      locked = true;
      failed = 0;
    }
    return Promise.resolve(locked ? '2026-01-01T00:15:00Z' : null);
  },
  clearFailures: () => {
    failed = 0;
    return Promise.resolve();
  },
  checkMethods: () => Promise.resolve({ ok: true }),
  recordSignIn: () => Promise.resolve(),
};
vi.mock('@/lib/coach-security/store', () => store);

let answer: unknown = null;
const check = () => {
  duringCheck?.();
  return Promise.resolve({ error: answer, data: answer ? { session: null } : { session: {} } });
};
const claims = { userId: 'u1', sessionId: 's1', aal: 'aal1', amr: [] };
let verdict = 'not_secure';
let approved = true;
vi.mock('./context', () => ({
  codeForNewPassword: () => false,
  loadSecurityContext: () =>
    Promise.resolve({
      claims,
      email: 'coach@example.test',
      host: 'coach.test',
      userAgent: null,
      row: { totp_factor_id: 'f1', device_epoch: 0 },
      state: { verdict: { kind: verdict }, facts: { codesSaved: false } },
      methods: () => Promise.resolve({ passkey: false, totp: approved }),
      supabase: { auth: { mfa: { challengeAndVerify: check }, verifyOtp: check, getClaims: () => Promise.resolve({ data: null, error: null }) } },
    }),
}));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: () => undefined, set: () => undefined }) }));
vi.mock('@/lib/coach-security/server', () => ({
  sessionClaims: () => claims,
  setSessionStep: () => Promise.resolve(),
  setFreshProof: () => Promise.resolve(),
  vouch: () => Promise.resolve(),
  freshStepExpiry: () => new Date(),
}));

const { stepUpCode, verifyCode, verifySetupEmailCode } = await import('./actions');

const checks = [
  { name: 'the code step', kind: 'not_secure', totp: true, send: (code: string) => verifyCode({ code, trust: false }) },
  { name: 'the step-up in Profile', kind: 'secure', totp: true, send: (code: string) => stepUpCode({ code }) },
  { name: 'the email code before the first set-up', kind: 'not_secure', totp: false, send: (code: string) => verifySetupEmailCode({ code }) },
];
const noAnswer = {
  'a dropped connection': new AuthRetryableFetchError('fetch failed', 0),
  'a server error': new AuthRetryableFetchError('down', 503),
  'too many requests': new AuthApiError('slow down', 429, 'over_request_rate_limit'),
  'an answer that is not Supabase\'s': new AuthUnknownError('not JSON', null),
};
const refused = new AuthApiError('Invalid code', 422, 'mfa_verification_failed');

beforeEach(() => {
  failed = 0;
  locked = false;
  logged.length = 0;
  duringCheck = null;
  store.giveBackAttempt.mockClear();
});

describe.each(checks)('$name', ({ kind, totp, send }) => {
  beforeEach(() => {
    verdict = kind;
    approved = totp;
  });

  it.each(Object.entries(noAnswer))('%s, ten times: never counted, never logged, never locked', async (_name, error) => {
    answer = error;
    for (let i = 0; i < 10; i++) expect(await send('123456')).toEqual({ ok: false, code: 'coach_gate_unavailable' });
    expect({ failed, locked, logged }).toEqual({ failed: 0, locked: false, logged: [] });
    answer = null;
    expect((await send('123456')).ok).toBe(true);
  });

  it('five wrong codes lock, also with outages in between', async () => {
    for (let i = 1; i <= 5; i++) {
      answer = noAnswer['a server error'];
      await send('123456');
      answer = refused;
      expect(await send('123456')).toEqual({ ok: false, code: i < 5 ? 'two_step_code_wrong' : 'two_step_locked' });
    }
    expect(logged).toHaveLength(5);
    answer = null;
    expect(await send('123456')).toEqual({ ok: false, code: 'two_step_locked' });
  });

  it('a malformed code counts too', async () => {
    expect(await send('abc')).toEqual({ ok: false, code: 'two_step_code_wrong' });
    expect(failed).toBe(1);
  });

  it('another try during the outage: this slot stays counted', async () => {
    answer = noAnswer['a server error'];
    duringCheck = () => void (failed += 1);
    await send('123456');
    expect(failed).toBe(2);
  });

  it('the database out of reach as well: still "try again", not an error page', async () => {
    answer = noAnswer['a server error'];
    store.giveBackAttempt.mockRejectedValueOnce(new Error('down'));
    expect(await send('123456')).toEqual({ ok: false, code: 'coach_gate_unavailable' });
  });
});
