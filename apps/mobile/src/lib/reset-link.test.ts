import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { isErrorCode } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { completeClientReset, resetTokenFromLink } from './reset-link';

const HASH = 'a'.repeat(64);

function fake(over: { verify?: unknown; update?: unknown } = {}) {
  const verifyOtp = vi.fn(() => Promise.resolve((over.verify as never) ?? { data: { user: { id: 'u1', email: 'c@example.com' } }, error: null }));
  const updateUser = vi.fn(() => Promise.resolve((over.update as never) ?? { data: {}, error: null }));
  const signOut = vi.fn(() => Promise.resolve({ error: null }));
  return { client: { auth: { verifyOtp, updateUser, signOut } } as never, verifyOtp, updateUser, signOut };
}

describe('resetTokenFromLink', () => {
  it('reads token_hash from the route param, else the link query; never the fragment', () => {
    expect(resetTokenFromLink(HASH, null)).toBe(HASH);
    expect(resetTokenFromLink(undefined, `https://sovafit.app/app/reset?token_hash=${HASH}`)).toBe(HASH);
    expect(resetTokenFromLink(undefined, `https://sovafit.app/app/reset#token_hash=${HASH}`)).toBeNull();
  });
  it('refuses anything that is not token-shaped', () => {
    expect(resetTokenFromLink('x', null)).toBeNull();
    expect(resetTokenFromLink('../../etc', null)).toBeNull();
    expect(resetTokenFromLink(undefined, 'not a url')).toBeNull();
    expect(resetTokenFromLink(['a'], null)).toBeNull();
  });
});

describe('completeClientReset', () => {
  const ok = () => Promise.resolve(false);
  it('checks the password first and spends no token on a bad one', async () => {
    const f = fake();
    expect(await completeClientReset(f.client, { tokenHash: HASH, password: 'short' }, ok)).toEqual({ ok: false, code: 'password_too_short' });
    expect(await completeClientReset(f.client, { tokenHash: HASH, password: 'x'.repeat(73) }, ok)).toEqual({ ok: false, code: 'password_too_long' });
    expect(f.verifyOtp).not.toHaveBeenCalled();
  });
  it('verifies the recovery token, sets the password and ends the other sessions', async () => {
    const f = fake();
    expect(await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, ok)).toEqual({ ok: true, email: 'c@example.com' });
    expect(f.verifyOtp).toHaveBeenCalledWith({ token_hash: HASH, type: 'recovery' });
    expect(f.updateUser).toHaveBeenCalledWith({ password: 'a long new password' });
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });
  it('a bad, used or expired link changes nothing', async () => {
    const f = fake({ verify: { data: { user: null }, error: new AuthApiError('Token has expired or is invalid', 403, 'otp_expired') } });
    expect(await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, ok)).toEqual({ ok: false, code: 'reset_link_expired' });
    expect(f.updateUser).not.toHaveBeenCalled();
  });
  it('a coach account is signed out again and its password is never touched', async () => {
    const f = fake();
    const res = await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, () => Promise.resolve(true));
    expect(res).toEqual({ ok: false, code: 'reset_coach_account' });
    expect(f.updateUser).not.toHaveBeenCalled();
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  it('fails closed when the role cannot be checked', async () => {
    const f = fake();
    const res = await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, () => Promise.resolve(null));
    expect(res).toEqual({ ok: false, code: 'password_save_failed' });
    expect(f.updateUser).not.toHaveBeenCalled();
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  it('ends the link session again on every failure after the link was accepted', async () => {
    const cases: unknown[] = [
      { data: {}, error: new AuthRetryableFetchError('Network request failed', 0) },
      { data: {}, error: new AuthApiError('aal2', 401, 'insufficient_aal') },
      { data: {}, error: new AuthApiError('boom', 500, 'unexpected_failure') },
      { data: {}, error: new AuthApiError('same', 422, 'same_password') },
    ];
    for (const update of cases) {
      const f = fake({ update });
      const r = await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, ok);
      expect(r.ok).toBe(false);
      expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
      expect(f.signOut).not.toHaveBeenCalledWith({ scope: 'others' });
    }
    const f = fake();
    f.updateUser.mockImplementationOnce(() => Promise.reject(new TypeError('Network request failed')));
    expect(await completeClientReset(f.client, { tokenHash: HASH, password: 'a long new password' }, ok)).toEqual({ ok: false, code: 'network_offline' });
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
  it('maps offline and reused-password failures to catalogue codes', async () => {
    const off = fake({ verify: { data: { user: null }, error: new AuthRetryableFetchError('Network request failed', 0) } });
    expect(await completeClientReset(off.client, { tokenHash: HASH, password: 'a long new password' }, ok)).toEqual({ ok: false, code: 'network_offline' });
    const same = fake({ update: { data: {}, error: new AuthApiError('same', 422, 'same_password') } });
    const r = await completeClientReset(same.client, { tokenHash: HASH, password: 'a long new password' }, ok);
    expect(r).toEqual({ ok: false, code: 'password_reused' });
    const aal = fake({ update: { data: {}, error: new AuthApiError('aal2 required', 401, 'insufficient_aal') } });
    expect(await completeClientReset(aal.client, { tokenHash: HASH, password: 'a long new password' }, ok)).toEqual({ ok: false, code: 'reset_needs_second_step' });
    for (const c of ['reset_link_expired', 'reset_coach_account', 'reset_needs_second_step', 'password_save_failed']) expect(isErrorCode(c)).toBe(true);
  });
});
