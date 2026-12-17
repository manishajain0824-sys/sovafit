import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

const takeSetup = vi.fn<(id: string) => Promise<boolean>>();
const noteSetup = vi.fn<(id: string) => Promise<void>>();
vi.mock('./store', () => ({
  takeSetup: (id: string) => takeSetup(id),
  noteSetup: (id: string) => noteSetup(id),
  takeAttempt: () => Promise.resolve(true),
  noteFailure: () => Promise.resolve(false),
  clearFailures: () => Promise.resolve(),
}));

import { finishSetup, startSetup } from './setup';

let factors: Array<{ id: string; factor_type: string; status: string }> = [];
const enroll = vi.fn<(a: unknown) => Promise<unknown>>();
const unenroll = vi.fn<(a: unknown) => Promise<unknown>>();
const challengeAndVerify = vi.fn<(a: unknown) => Promise<unknown>>();
const supabase = {
  auth: {
    mfa: {
      listFactors: () => Promise.resolve({ error: null, data: { all: factors } }),
      enroll: (a: unknown) => enroll(a),
      unenroll: (a: unknown) => unenroll(a),
      challengeAndVerify: (a: unknown) => challengeAndVerify(a),
    },
  },
} as unknown as SupabaseClient<Database>;

beforeEach(() => {
  factors = [];
  takeSetup.mockReset().mockResolvedValue(true);
  noteSetup.mockReset().mockResolvedValue();
  enroll.mockReset().mockResolvedValue({ error: null, data: { id: 'f-new', totp: { qr_code: 'qr', secret: 'ABC' } } });
  unenroll.mockReset().mockResolvedValue({ error: null });
  challengeAndVerify.mockReset().mockResolvedValue({ error: null });
});

describe('two-step set-up for a future admin', () => {
  it('starts: clears an unfinished factor and returns the QR code', async () => {
    factors = [{ id: 'old', factor_type: 'totp', status: 'unverified' }];
    expect(await startSetup(supabase, 'u1')).toEqual({ ok: true, factorId: 'f-new', qrCode: 'qr', secret: 'ABC' });
    expect(unenroll).toHaveBeenCalledWith({ factorId: 'old' });
  });
  it('is rate-limited before anything is created', async () => {
    takeSetup.mockResolvedValue(false);
    expect((await startSetup(supabase, 'u1')).ok).toBe(false);
    expect(enroll).not.toHaveBeenCalled();
  });
  it('never adds a second authenticator', async () => {
    factors = [{ id: 'f1', factor_type: 'totp', status: 'verified' }];
    expect((await startSetup(supabase, 'u1')).ok).toBe(false);
    expect((await finishSetup(supabase, 'u1', '123456', 'f1')).ok).toBe(false);
    expect(enroll).not.toHaveBeenCalled();
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });
  it('records the set-up only when the code is right', async () => {
    factors = [{ id: 'f-new', factor_type: 'totp', status: 'unverified' }];
    challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await finishSetup(supabase, 'u1', '123456', 'f-new')).ok).toBe(false);
    expect(noteSetup).not.toHaveBeenCalled();
    challengeAndVerify.mockResolvedValue({ error: null });
    expect(await finishSetup(supabase, 'u1', '123456', 'f-new')).toEqual({ ok: true });
    expect(noteSetup).toHaveBeenCalledWith('u1');
  });
});
