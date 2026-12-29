import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const takeAttempt = vi.fn<(id: string) => Promise<number | null>>();
const giveBackAttempt = vi.fn<(id: string, slot: number) => Promise<void>>();
const noteFailure = vi.fn<(id: string) => Promise<boolean>>();
const clearFailures = vi.fn<(id: string) => Promise<void>>();
const codeFresh = vi.fn<(id: string, sid: string | null) => Promise<boolean>>();
const recordCode = vi.fn<(id: string, sid: string) => Promise<boolean>>();
vi.mock('./store', () => ({
  takeAttempt: (id: string) => takeAttempt(id),
  giveBackAttempt: (id: string, slot: number) => giveBackAttempt(id, slot),
  noteFailure: (id: string) => noteFailure(id),
  clearFailures: (id: string) => clearFailures(id),
  codeFresh: (id: string, sid: string | null) => codeFresh(id, sid),
  recordCode: (id: string, sid: string) => recordCode(id, sid),
}));

import { checkAdminCode, ensureFreshCode, type CodeResult } from './verify';

const err = (r: CodeResult) => (r.ok ? '' : r.error);
import { AuthApiError, AuthRetryableFetchError, AuthUnknownError, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

const challengeAndVerify = vi.fn<(a: { factorId: string; code: string }) => Promise<{ error: unknown }>>();
let factorsError: unknown = null;
let amr: Array<{ method: string; timestamp: number }> = [];
let factors = [{ id: 'f-new', factor_type: 'totp', status: 'unverified' }, { id: 'f1', factor_type: 'totp', status: 'verified' }];
const supabase = {
  auth: {
    mfa: {
      listFactors: () => Promise.resolve(factorsError ? { error: factorsError, data: null } : { error: null, data: { all: factors } }),
      challengeAndVerify: (a: { factorId: string; code: string }) => challengeAndVerify(a),
    },
    getClaims: () => Promise.resolve({ data: { claims: { amr, session_id: 's1' } } }),
  },
} as unknown as SupabaseClient<Database>;

beforeEach(() => {
  takeAttempt.mockReset().mockResolvedValue(3);
  giveBackAttempt.mockReset().mockResolvedValue();
  factorsError = null;
  noteFailure.mockReset().mockResolvedValue(false);
  clearFailures.mockReset().mockResolvedValue();
  challengeAndVerify.mockReset().mockResolvedValue({ error: null });
  amr = [];
  factors = [{ id: 'f-new', factor_type: 'totp', status: 'unverified' }, { id: 'f1', factor_type: 'totp', status: 'verified' }];
  codeFresh.mockReset().mockResolvedValue(false);
  recordCode.mockReset().mockResolvedValue(true);
});

describe('checkAdminCode (admin two-step, on the server)', () => {
  it('takes an attempt slot before asking Supabase, and refuses while locked', async () => {
    takeAttempt.mockResolvedValue(null);
    expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toContain('Too many wrong codes');
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
  it('a wrong code is counted; the 5th locks', async () => {
    challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toContain("didn't work");
    noteFailure.mockResolvedValue(true);
    expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toContain('Too many');
    expect(noteFailure).toHaveBeenCalledTimes(2);
    expect(clearFailures).not.toHaveBeenCalled();
  });
  it('no answer from Supabase is not a wrong code: nothing is counted and the slot goes back', async () => {
    const down = [new AuthRetryableFetchError('fetch failed', 0), new AuthRetryableFetchError('down', 503), new AuthApiError('slow down', 429, 'over_request_rate_limit'), new AuthUnknownError('not JSON', null)];
    for (const error of down) {
      giveBackAttempt.mockClear();
      challengeAndVerify.mockResolvedValue({ error });
      expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toBe("We couldn't load this. Try again.");
      expect(giveBackAttempt.mock.calls).toEqual([['u1', 3]]);
    }
    challengeAndVerify.mockClear();
    giveBackAttempt.mockClear().mockRejectedValue(new Error('database down too'));
    factorsError = down[0];
    expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toBe("We couldn't load this. Try again.");
    expect(giveBackAttempt).toHaveBeenCalledOnce();
    expect(challengeAndVerify).not.toHaveBeenCalled();
    expect(noteFailure).not.toHaveBeenCalled();
    expect(clearFailures).not.toHaveBeenCalled();
  });
  it('a refused code always counts and never gives its slot back', async () => {
    for (const status of [400, 401, 403, 422]) {
      noteFailure.mockClear();
      challengeAndVerify.mockResolvedValue({ error: new AuthApiError('Invalid TOTP code entered', status, 'mfa_verification_failed') });
      expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toContain("didn't work");
      expect(noteFailure).toHaveBeenCalledOnce();
    }
    expect(giveBackAttempt).not.toHaveBeenCalled();
  });
  it('a malformed code counts as wrong without asking Supabase', async () => {
    await checkAdminCode(supabase, 'u1', 'abc');
    expect(noteFailure).toHaveBeenCalledOnce();
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
  it('a right code against the verified authenticator clears the count', async () => {
    expect(await checkAdminCode(supabase, 'u1', '123 456')).toEqual({ ok: true });
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
    expect(clearFailures).toHaveBeenCalledWith('u1');
  });
  it('with a verified authenticator, a factorId from the browser is ignored (no second, self-enrolled authenticator)', async () => {
    await checkAdminCode(supabase, 'u1', '123456', 'f-new');
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
  });
  it('refuses an account with more than one verified authenticator, without asking Supabase', async () => {
    factors = [{ id: 'f1', factor_type: 'totp', status: 'verified' }, { id: 'f2', factor_type: 'totp', status: 'verified' }];
    expect(err(await checkAdminCode(supabase, 'u1', '123456'))).toContain('more than one authenticator');
    expect(challengeAndVerify).not.toHaveBeenCalled();
    expect(clearFailures).not.toHaveBeenCalled();
  });
  it('the first code of a new authenticator, only while there is no verified one', async () => {
    factors = [{ id: 'f-new', factor_type: 'totp', status: 'unverified' }];
    await checkAdminCode(supabase, 'u1', '123456', 'f-new');
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f-new', code: '123456' });
    challengeAndVerify.mockClear();
    expect(await checkAdminCode(supabase, 'u1', '123456', 'someone-elses')).toMatchObject({ ok: false });
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
});

describe('ensureFreshCode (owner actions)', () => {
  it('passes when this server checked a code in the last 10 minutes', async () => {
    codeFresh.mockResolvedValue(true);
    expect(await ensureFreshCode(supabase, 'u1', undefined)).toEqual({ ok: true });
    expect(codeFresh).toHaveBeenCalledWith('u1', 's1');
  });
  it('ignores a fresh amr time in the token (a code sent straight to Supabase Auth moves it)', async () => {
    amr = [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }];
    expect(await ensureFreshCode(supabase, 'u1', undefined)).toMatchObject({ ok: false, needsCode: true });
  });
  it('asks for a code, then checks it with the lock-out and records it', async () => {
    expect(await ensureFreshCode(supabase, 'u1', '123456')).toEqual({ ok: true });
    expect(takeAttempt).toHaveBeenCalledOnce();
    expect(recordCode).toHaveBeenCalledWith('u1', 's1');
  });
  it('a session past its 12 hours is not renewed by a code', async () => {
    recordCode.mockResolvedValue(false);
    expect(await ensureFreshCode(supabase, 'u1', '123456')).toMatchObject({ ok: false });
  });
});

describe('the service-role store stays on the server', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
    });
  it('no client component imports it (or the code check)', () => {
    const root = join(__dirname, '..', '..');
    const offenders = files(root).filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /^['"]use client['"]/m.test(src) && /admin-security\/(store|verify)/.test(src);
    });
    expect(offenders).toEqual([]);
  });
});
