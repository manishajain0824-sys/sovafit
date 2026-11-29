import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const takeAttempt = vi.fn<(id: string) => Promise<boolean>>();
const noteFailure = vi.fn<(id: string) => Promise<boolean>>();
const clearFailures = vi.fn<(id: string) => Promise<void>>();
vi.mock('./store', () => ({
  takeAttempt: (id: string) => takeAttempt(id),
  noteFailure: (id: string) => noteFailure(id),
  clearFailures: (id: string) => clearFailures(id),
}));

import { checkAdminCode, ensureFreshCode, type CodeResult } from './verify';

const err = (r: CodeResult) => (r.ok ? '' : r.error);
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

const challengeAndVerify = vi.fn<(a: { factorId: string; code: string }) => Promise<{ error: unknown }>>();
let amr: Array<{ method: string; timestamp: number }> = [];
const supabase = {
  auth: {
    mfa: {
      listFactors: () => Promise.resolve({ error: null, data: { all: [{ id: 'f-new', factor_type: 'totp', status: 'unverified' }, { id: 'f1', factor_type: 'totp', status: 'verified' }] } }),
      challengeAndVerify: (a: { factorId: string; code: string }) => challengeAndVerify(a),
    },
    getClaims: () => Promise.resolve({ data: { claims: { amr } } }),
  },
} as unknown as SupabaseClient<Database>;

beforeEach(() => {
  takeAttempt.mockReset().mockResolvedValue(true);
  noteFailure.mockReset().mockResolvedValue(false);
  clearFailures.mockReset().mockResolvedValue();
  challengeAndVerify.mockReset().mockResolvedValue({ error: null });
  amr = [];
});

describe('checkAdminCode (admin two-step, on the server)', () => {
  it('takes an attempt slot before asking Supabase, and refuses while locked', async () => {
    takeAttempt.mockResolvedValue(false);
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
  it('the first code of a new authenticator is checked against that one only', async () => {
    await checkAdminCode(supabase, 'u1', '123456', 'f-new');
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f-new', code: '123456' });
    expect(await checkAdminCode(supabase, 'u1', '123456', 'someone-elses')).toMatchObject({ ok: false });
  });
});

describe('ensureFreshCode (owner actions)', () => {
  const now = () => Math.floor(Date.now() / 1000);
  it('passes with a code from the last 10 minutes', async () => {
    amr = [{ method: 'totp', timestamp: now() - 60 }];
    expect(await ensureFreshCode(supabase, 'u1', undefined)).toEqual({ ok: true });
  });
  it('asks for a code otherwise, then checks it with the lock-out', async () => {
    amr = [{ method: 'totp', timestamp: now() - 3600 }];
    expect(await ensureFreshCode(supabase, 'u1', undefined)).toMatchObject({ ok: false, needsCode: true });
    expect(await ensureFreshCode(supabase, 'u1', '123456')).toEqual({ ok: true });
    expect(takeAttempt).toHaveBeenCalledOnce();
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
