import { AuthRetryableFetchError, FunctionsFetchError } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: {} }));
import { signIn } from './sign-in';
import { resetErrorCode } from './forgot-password';
import { completeClientReset } from './reset-link';
import { joinInvite, loadInvite } from './join-invite';
import { photoErrorCode } from './progress-photos-logic';

// "You're offline" only when the request never reached the server. A timeout (it may have arrived) gets other words
// the app already has; every other path keeps behaving as before.
const timeout = () => new Error('The request timed out.');
const noSignal = () => new TypeError('Network request failed');
const HASH = 'a'.repeat(64);

describe('sign in', () => {
  it('no signal says offline, a timeout says it is taking too long', async () => {
    expect(await signIn(() => Promise.reject(noSignal()), 'a@b.co', 'pw')).toBe('network_offline');
    expect(await signIn(() => Promise.reject(timeout()), 'a@b.co', 'pw')).toBe('sign_in_timeout');
    expect(await signIn(() => Promise.resolve({ error: timeout() } as never), 'a@b.co', 'pw')).toBe('sign_in_timeout');
    expect(await signIn(() => Promise.resolve({ error: noSignal() } as never), 'a@b.co', 'pw')).toBe('network_offline');
  });
});

describe('forgot password', () => {
  it('a timeout says the email could not be sent, no signal says offline', () => {
    expect(resetErrorCode(noSignal())).toBe('network_offline');
    expect(resetErrorCode(timeout())).toBe('reset_send_failed');
  });
});

describe('reset link', () => {
  const client = (verify: unknown, update?: unknown) =>
    ({ auth: { verifyOtp: () => Promise.resolve(verify), updateUser: () => Promise.resolve(update ?? { data: {}, error: null }), signOut: () => Promise.resolve({ error: null }) } }) as never;
  const go = (c: never) => completeClientReset(c, { tokenHash: HASH, password: 'a long new password' }, () => Promise.resolve(false));
  it('verifying: no signal is offline, a timeout is a plain failure, never "expired"', async () => {
    expect(await go(client({ data: {}, error: new AuthRetryableFetchError('Network request failed', 0) }))).toEqual({ ok: false, code: 'network_offline' });
    expect(await go(client({ data: {}, error: new AuthRetryableFetchError('The request timed out.', 0) }))).toEqual({ ok: false, code: 'server_error' });
  });
  it('saving: a timeout says the password could not be saved', async () => {
    const ok = { data: { user: { id: 'u1', email: 'c@e.co' } }, error: null };
    expect(await go(client(ok, { data: {}, error: new AuthRetryableFetchError('Network request failed', 0) }))).toEqual({ ok: false, code: 'network_offline' });
    expect(await go(client(ok, { data: {}, error: new AuthRetryableFetchError('The request timed out.', 0) }))).toEqual({ ok: false, code: 'password_save_failed' });
  });
});

describe('join invite', () => {
  const fetchErr = (inner: Error) => Object.assign(new FunctionsFetchError(inner), {});
  const client = (preview: unknown, invoke?: unknown) => ({ rpc: () => (preview instanceof Error ? Promise.reject(preview) : Promise.resolve(preview)), functions: { invoke: () => (invoke instanceof Error ? Promise.reject(invoke) : Promise.resolve(invoke)) }, auth: {} }) as never;
  const token = 'A'.repeat(43);
  const input = { token, password: 'password-10', firstName: 'Sam', lastName: 'Lee', dateOfBirth: '1990-03-07', adult: true as const };
  it('loading the invite: no signal is offline, a timeout is a server problem', async () => {
    expect(await loadInvite(client(noSignal()), token)).toEqual({ status: 'offline' });
    expect(await loadInvite(client(timeout()), token)).toEqual({ status: 'server' });
    expect(await loadInvite(client({ data: null, error: { message: 'TypeError: Network request failed', code: '' } }), token)).toEqual({ status: 'offline' });
    expect(await loadInvite(client({ data: null, error: { message: 'The request timed out.', code: '' } }), token)).toEqual({ status: 'server' });
  });
  it('joining: a dropped call is offline, a timeout is a server problem', async () => {
    expect(await joinInvite(client(null, { data: null, error: fetchErr(noSignal()) }), input)).toEqual({ ok: false, reason: 'offline' });
    expect(await joinInvite(client(null, { data: null, error: fetchErr(timeout()) }), input)).toEqual({ ok: false, reason: 'server' });
    expect(await joinInvite(client(null, noSignal()), input)).toEqual({ ok: false, reason: 'offline' });
    expect(await joinInvite(client(null, timeout()), input)).toEqual({ ok: false, reason: 'server' });
  });
});

describe('progress photos', () => {
  it('a timeout does not claim nothing was saved', () => {
    expect(photoErrorCode(noSignal())).toBe('offline');
    expect(photoErrorCode(timeout())).toBe('failed');
  });
});
