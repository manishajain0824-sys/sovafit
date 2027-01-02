import { beforeEach, describe, expect, it, vi } from 'vitest';

// Coach self sign-up actions: the order of checks and what reaches the database, Supabase Auth and the mailer, with
// every outside call mocked. The database half is supabase/tests/coach_signup.test.sql.
const calls: string[] = [];
let requestHeaders = new Headers();
let previewCookie: string | undefined;
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(requestHeaders),
  cookies: () => Promise.resolve({ get: () => (previewCookie ? { value: previewCookie } : undefined) }),
}));
class Redirect extends Error {
  constructor(public url: string) {
    super('NEXT_REDIRECT');
  }
}
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));

const human = vi.fn<(...a: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
vi.mock('@/lib/coach-security/turnstile', () => ({
  TURNSTILE_FIELD: 'cf-turnstile-response',
  hostnameOf: (h: string | null) => h?.replace(/:\d+$/, '') ?? null,
  verifyTurnstile: (...a: unknown[]) => {
    calls.push('turnstile');
    return human(...a);
  },
}));

const db = vi.hoisted(() => ({
  billingEnabled: vi.fn<() => Promise<boolean>>(),
  startSignupRow: vi.fn<(...a: unknown[]) => Promise<string>>(),
  checkSignupCode: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  createCoachAccount: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  deleteAccount: vi.fn<(...a: unknown[]) => Promise<boolean>>(() => Promise.resolve(true)),
  completeSignup: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  findCompletedSignup: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}));
vi.mock('@/lib/marketing/signup-db', () =>
  Object.fromEntries(
    Object.entries(db).map(([k, fn]) => [
      k,
      (...a: unknown[]) => {
        calls.push(k);
        return (fn as (...x: unknown[]) => unknown)(...a);
      },
    ]),
  ),
);
let salt: string | null = 'a-long-enough-salt-value';
vi.mock('@/lib/marketing/quota', () => ({
  visitorSalt: () => salt,
  visitorHash: (ip: string | null) => Promise.resolve(ip ? `hash(${ip})` : null),
}));

const mailed: { to: string; subject: string; text: string }[] = [];
const send = vi.fn<(m: { to: string; subject: string; text: string }) => Promise<boolean>>((m) => {
  mailed.push(m);
  return Promise.resolve(true);
});
vi.mock('@/lib/marketing/mailer', () => ({
  sendCoachEmail: (m: { to: string; subject: string; text: string }) => {
    calls.push('mail');
    return send(m);
  },
}));
const report = vi.hoisted(() => vi.fn<(e: { code: string }) => void>());
vi.mock('@/lib/analytics/server', () => ({ reportServerError: report }));

import { finishSignup, startSignup, type SignupState } from './actions';

// A typed asymmetric matcher (expect.stringMatching returns any).
const has = (re: RegExp): string => expect.stringMatching(re) as string;

const TOKEN = 'preview-token-0123456789abcdef';
const START: SignupState = { step: 'details', signupId: '', email: '', message: '', field: null, attempt: 0 };
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const details = (extra: Record<string, string> = {}) =>
  fd({ name: 'Maya Torres', business: 'Maya Fit', email: 'Maya@Example.com', password: 'correct horse battery', timezone: 'Asia/Kolkata', adult: 'on', 'cf-turnstile-response': 't', ...extra });

beforeEach(() => {
  calls.length = 0;
  mailed.length = 0;
  vi.unstubAllEnvs();
  vi.stubEnv('MARKETING_PREVIEW_TOKEN', TOKEN);
  previewCookie = TOKEN;
  requestHeaders = new Headers({ host: 'sovafit.app', 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'US' });
  human.mockResolvedValue(true);
  db.billingEnabled.mockResolvedValue(true);
  db.startSignupRow.mockResolvedValue('code');
  db.checkSignupCode.mockResolvedValue({ ok: true, email: 'maya@example.com', firstName: 'Maya', lastName: 'Torres', businessName: 'Maya Fit' });
  db.createCoachAccount.mockResolvedValue({ ok: true, userId: 'user-1' });
  db.completeSignup.mockResolvedValue({ ok: true, workspaceId: 'ws-1', trialEndsAt: '2026-12-31T00:00:00Z' });
  db.findCompletedSignup.mockResolvedValue({ kind: 'none' });
  db.deleteAccount.mockClear();
  salt = 'a-long-enough-salt-value';
  send.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('startSignup', () => {
  it('billing off: refused before anything else runs', async () => {
    db.billingEnabled.mockResolvedValue(false);
    const r = await startSignup(START, details());
    expect(r).toMatchObject({ step: 'details', message: has(/not open/) });
    expect(calls).toEqual(['billingEnabled']);
  });

  it('a hidden site takes no sign-ups', async () => {
    previewCookie = undefined;
    const r = await startSignup(START, details());
    expect(r.step).toBe('details');
    expect(calls).toEqual(['billingEnabled']);
  });

  it('checks fields, then Turnstile, then the database, then emails the code', async () => {
    const r = await startSignup(START, details());
    expect(calls).toEqual(['billingEnabled', 'turnstile', 'startSignupRow', 'mail']);
    expect(r).toMatchObject({ step: 'code', email: 'maya@example.com', attempt: 1 });
    expect(r.signupId).toMatch(/^[0-9a-f-]{36}$/);
    const args = db.startSignupRow.mock.calls[0]![0] as Record<string, unknown>;
    expect(args).toMatchObject({ id: r.signupId, email: 'maya@example.com', firstName: 'Maya', lastName: 'Torres', business: 'Maya Fit', country: 'US', timezone: 'Asia/Kolkata', visitor: 'hash(203.0.113.7)' });
    expect(args.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(args)).not.toContain('correct horse');
    expect(mailed[0]!.to).toBe('maya@example.com');
    expect(mailed[0]!.subject).toMatch(/^\d{6} is your Sovafit code$/);
    // The inbox isn't proved yet: the email never repeats the typed name.
    expect(mailed[0]!.text).not.toContain('Maya');
  });

  it('production without the visitor salt or the code pepper: refused before the database', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SIGNUP_CODE_PEPPER', 'signup-pepper-0123456789abcdef-0123');
    salt = null;
    expect(await startSignup(START, details())).toMatchObject({ step: 'details', message: has(/isn’t working/) });
    salt = 'a-long-enough-salt-value';
    // RECOVERY_CODE_PEPPER is not enough in production.
    vi.stubEnv('SIGNUP_CODE_PEPPER', '');
    vi.stubEnv('RECOVERY_CODE_PEPPER', 'recovery-pepper-0123456789abcdef-0123');
    expect(await startSignup(START, details())).toMatchObject({ step: 'details', message: has(/isn’t working/) });
    expect(calls).not.toContain('startSignupRow');
  });

  it('the code hash is keyed with the server pepper', async () => {
    vi.stubEnv('SIGNUP_CODE_PEPPER', 'pepper-one-0123456789');
    await startSignup(START, details());
    const one = (db.startSignupRow.mock.calls[0]![0] as { id: string; codeHash: string });
    const code = /\d{6}/.exec(mailed[0]!.subject)![0];
    const { signupCodeHash } = await import('@/lib/marketing/signup');
    expect(one.codeHash).toBe(await signupCodeHash(one.id, code, 'pepper-one-0123456789'));
  });

  it('the ?region= override never changes the market: the country is Cloudflare\'s', async () => {
    requestHeaders = new Headers({ host: 'sovafit.app', 'cf-ipcountry': 'US', referer: 'https://sovafit.app/signup?region=in' });
    await startSignup(START, details({ region: 'in', country: 'India' }));
    expect(db.startSignupRow.mock.calls[0]![0]).toMatchObject({ country: 'US' });
  });

  it('a field error stops before Turnstile', async () => {
    const r = await startSignup(START, details({ email: 'x@mailinator.com' }));
    expect(r).toMatchObject({ step: 'details', field: 'email' });
    expect(calls).toEqual(['billingEnabled']);
  });

  it('a failed security check stops before the database', async () => {
    human.mockResolvedValue(false);
    const r = await startSignup(START, details());
    expect(r).toMatchObject({ step: 'details', message: has(/security check/) });
    expect(calls).not.toContain('startSignupRow');
  });

  it.each(['exists', 'trial_used'])('%s: emails a notice instead of a code, and answers the same', async (status) => {
    db.startSignupRow.mockResolvedValue(status);
    const r = await startSignup(START, details());
    expect(r).toMatchObject({ step: 'code', email: 'maya@example.com' });
    expect(mailed[0]!.subject).not.toMatch(/code/);
    expect(mailed[0]!.text).not.toContain('Maya');
    expect(mailed[0]!.text).toContain('https://coach.sovafit.app/sign-in');
  });

  it('limits are explained', async () => {
    db.startSignupRow.mockResolvedValue('limited');
    expect((await startSignup(START, details())).message).toMatch(/Too many/);
    db.startSignupRow.mockResolvedValue('busy');
    expect((await startSignup(START, details())).message).toMatch(/support@sovafit.app/);
  });

  it.each(['code', 'exists', 'trial_used'])('%s: a failed send gives the same error (reveals nothing)', async (status) => {
    db.startSignupRow.mockResolvedValue(status);
    send.mockResolvedValueOnce(false);
    expect(await startSignup(START, details())).toMatchObject({ step: 'details', message: 'We couldn’t send your code. Please try again in a minute, or email support@sovafit.app.' });
  });
});

describe('finishSignup', () => {
  const code = (extra: Record<string, string> = {}) =>
    fd({ signupId: '0b6c3f4e-5d1a-4c2b-9e8f-7a6b5c4d3e2f', email: 'maya@example.com', code: '123 456', password: 'correct horse battery', adult: 'on', agreement_shown: 'S', 'cf-turnstile-response': 't', ...extra });
  const AT_CODE: SignupState = { ...START, step: 'code', signupId: '0b6c3f4e-5d1a-4c2b-9e8f-7a6b5c4d3e2f', email: 'maya@example.com' };

  it('checks the code, creates the account, completes, welcomes, then sends the coach to sign in', async () => {
    const err = await finishSignup(AT_CODE, code()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Redirect);
    // No email in the address.
    expect((err as Redirect).url).toBe('https://coach.sovafit.app/sign-in?welcome=1');
    expect(calls).toEqual(['billingEnabled', 'turnstile', 'checkSignupCode', 'createCoachAccount', 'completeSignup', 'mail']);
    expect(db.createCoachAccount.mock.calls[0]![0]).toEqual({ email: 'maya@example.com', password: 'correct horse battery', firstName: 'Maya', lastName: 'Torres', dateOfBirth: null, agreementShown: 'S' });
    expect(mailed[0]!.subject).toBe('Welcome to Sovafit');
  });

  it('locally the coach site is localhost on the same port', async () => {
    requestHeaders = new Headers({ host: '127.0.0.1:3000' });
    vi.stubEnv('MARKETING_DEV_HOST', '127.0.0.1');
    const err = (await finishSignup(AT_CODE, code()).catch((e: unknown) => e)) as Redirect;
    expect(err.url).toBe('http://localhost:3000/sign-in?welcome=1');
  });

  it('billing off: refused', async () => {
    db.billingEnabled.mockResolvedValue(false);
    expect(await finishSignup(AT_CODE, code())).toMatchObject({ step: 'code', message: has(/not open/) });
    expect(calls).toEqual(['billingEnabled']);
  });

  it('a malformed code never reaches the database', async () => {
    expect(await finishSignup(AT_CODE, code({ code: '12' }))).toMatchObject({ field: 'code' });
    expect(calls).not.toContain('checkSignupCode');
  });

  it('a wrong or expired code says so', async () => {
    db.checkSignupCode.mockResolvedValue({ ok: false, reason: 'wrong' });
    expect(await finishSignup(AT_CODE, code())).toMatchObject({ step: 'code', field: 'code', message: has(/isn’t right/) });
    db.checkSignupCode.mockResolvedValue({ ok: false, reason: 'expired' });
    expect(await finishSignup(AT_CODE, code())).toMatchObject({ step: 'code', message: has(/new code/) });
    expect(calls).not.toContain('createCoachAccount');
  });

  it('the account is removed again when the workspace step fails, so the email can retry', async () => {
    db.completeSignup.mockResolvedValue({ ok: false, reason: 'unavailable' });
    const r = await finishSignup(AT_CODE, code());
    expect(r).toMatchObject({ step: 'code', message: has(/try again/i) });
    expect(db.deleteAccount).toHaveBeenCalledWith('user-1');
    expect(mailed).toHaveLength(0);
  });

  it('a lost answer from a sign-up that did commit is a success, and the account is kept', async () => {
    db.completeSignup.mockResolvedValue({ ok: false, reason: 'unavailable' });
    db.findCompletedSignup.mockResolvedValue({ kind: 'done', result: { ok: true, workspaceId: 'ws-1', trialEndsAt: '2026-12-31T00:00:00Z' } });
    const err = await finishSignup(AT_CODE, code()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Redirect);
    expect(db.findCompletedSignup).toHaveBeenCalledWith('0b6c3f4e-5d1a-4c2b-9e8f-7a6b5c4d3e2f', 'user-1');
    expect(db.deleteAccount).not.toHaveBeenCalled();
  });

  it('a lost answer that can\'t be checked keeps the account and asks the coach to write to support', async () => {
    db.completeSignup.mockResolvedValue({ ok: false, reason: 'unavailable' });
    db.findCompletedSignup.mockResolvedValue({ kind: 'unknown' });
    expect(await finishSignup(AT_CODE, code())).toMatchObject({ step: 'code', message: has(/support@sovafit.app/) });
    expect(db.deleteAccount).not.toHaveBeenCalled();
  });

  it('a lost answer that did not commit undoes the account', async () => {
    db.completeSignup.mockResolvedValue({ ok: false, reason: 'unavailable' });
    expect((await finishSignup(AT_CODE, code())).message).toMatch(/try again/i);
    expect(db.deleteAccount).toHaveBeenCalledWith('user-1');
  });

  describe('no answer from the last step: it is asked once more before anything is undone', () => {
    const noAnswer = { ok: false, reason: 'no_answer' };
    const workspace = { ok: true, workspaceId: 'ws-1', trialEndsAt: '2026-12-31T00:00:00Z' };

    it('the second call finishes it', async () => {
      db.completeSignup.mockResolvedValueOnce(noAnswer).mockResolvedValueOnce(workspace);
      expect(await finishSignup(AT_CODE, code()).catch((e: unknown) => e)).toBeInstanceOf(Redirect);
      expect(db.completeSignup).toHaveBeenCalledTimes(2);
      expect(db.completeSignup).toHaveBeenLastCalledWith('0b6c3f4e-5d1a-4c2b-9e8f-7a6b5c4d3e2f', 'user-1');
      expect(db.deleteAccount).not.toHaveBeenCalled();
    });

    it('the first call had finished: a success, looked up after the second call', async () => {
      db.completeSignup.mockResolvedValueOnce(noAnswer).mockResolvedValueOnce({ ok: false, reason: 'not_verified' });
      db.findCompletedSignup.mockResolvedValue({ kind: 'done', result: workspace });
      expect(await finishSignup(AT_CODE, code()).catch((e: unknown) => e)).toBeInstanceOf(Redirect);
      expect(calls.slice(-4)).toEqual(['completeSignup', 'completeSignup', 'findCompletedSignup', 'mail']);
      expect(db.deleteAccount).not.toHaveBeenCalled();
    });

    it.each(['not_verified', 'trial_used'])('%s the second time and nothing was made: the account is removed', async (reason) => {
      db.completeSignup.mockResolvedValueOnce(noAnswer).mockResolvedValueOnce({ ok: false, reason });
      await finishSignup(AT_CODE, code());
      expect(calls.slice(-2)).toEqual(['findCompletedSignup', 'deleteAccount']);
    });

    // These answers can come while the first call is still running.
    it.each(['no_answer', 'unavailable', 'closed'])('%s the second time and nothing found yet: the account is kept', async (reason) => {
      db.completeSignup.mockResolvedValueOnce(noAnswer).mockResolvedValueOnce({ ok: false, reason });
      expect(await finishSignup(AT_CODE, code())).toMatchObject({ step: 'code', message: has(/support@sovafit.app/) });
      expect(db.completeSignup).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenCalledWith(expect.objectContaining({ code: 'signup_complete_unknown' }));
      expect(db.deleteAccount).not.toHaveBeenCalled();
    });
  });

  it('another sign-up of the same person finished first: trial_used, and this account is removed', async () => {
    db.completeSignup.mockResolvedValue({ ok: false, reason: 'trial_used' });
    expect((await finishSignup(AT_CODE, code())).message).toMatch(/already had a free trial/);
    expect(db.findCompletedSignup).not.toHaveBeenCalled();
    expect(db.deleteAccount).toHaveBeenCalledWith('user-1');
  });

  it('an account that can’t be removed again: the coach is asked to write to support, never told to try again', async () => {
    db.deleteAccount.mockResolvedValue(false);
    for (const reason of ['unavailable', 'not_verified', 'closed']) {
      db.completeSignup.mockResolvedValue({ ok: false, reason });
      const { message } = await finishSignup(AT_CODE, code());
      expect(message, reason).toMatch(/couldn’t finish creating your account. Email support@sovafit.app/);
      expect(message, reason).not.toMatch(/try again/i);
    }
    db.createCoachAccount.mockResolvedValue({ ok: false, reason: 'not_undone' });
    expect((await finishSignup(AT_CODE, code())).message).toMatch(/couldn’t finish creating your account/);
    db.deleteAccount.mockResolvedValue(true);
  });

  it('under 18 and the account can’t be removed again: the same answer, and it is reported', async () => {
    report.mockClear();
    db.createCoachAccount.mockResolvedValue({ ok: false, reason: 'under_18' });
    const answer = await finishSignup(AT_CODE, code());
    expect(report).not.toHaveBeenCalled();
    db.createCoachAccount.mockResolvedValue({ ok: false, reason: 'under_18', accountStays: true });
    expect((await finishSignup(AT_CODE, code())).message).toBe(answer.message);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ code: 'signup_undo_failed' }));
  });

  it('an email that got an account meanwhile is sent to sign in', async () => {
    db.createCoachAccount.mockResolvedValue({ ok: false, reason: 'exists' });
    expect((await finishSignup(AT_CODE, code())).message).toMatch(/already has an account/);
    expect(calls).not.toContain('completeSignup');
  });

  it('the age gate is checked again: a date of birth goes to the account, under 18 or no tick returns to the details', async () => {
    await finishSignup(AT_CODE, code({ dob: '1988-06-01' })).catch(() => undefined);
    expect(db.createCoachAccount.mock.calls[0]![0]).toMatchObject({ dateOfBirth: '1988-06-01' });
    calls.length = 0;
    const young = `${new Date().getUTCFullYear() - 12}-05-05`;
    expect(await finishSignup(AT_CODE, code({ dob: young }))).toMatchObject({ step: 'details', field: 'dob', message: 'Sovafit is for adults 18 and over.' });
    expect(await finishSignup(AT_CODE, code({ adult: '' }))).toMatchObject({ step: 'details', field: 'adult' });
    expect(calls).not.toContain('createCoachAccount');
  });

  it('a weak password returns to the details step', async () => {
    expect(await finishSignup(AT_CODE, code({ password: 'short' }))).toMatchObject({ step: 'details', field: 'password' });
    expect(calls).not.toContain('checkSignupCode');
  });
});
