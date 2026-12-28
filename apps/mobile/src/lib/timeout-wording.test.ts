import { AuthRetryableFetchError, FunctionsFetchError } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: {} }));
import { signIn } from './sign-in';
import { resetErrorCode } from './forgot-password';
import { completeClientReset } from './reset-link';
import { joinInvite, loadInvite } from './join-invite';
import { photoErrorCode, shouldReportPhotoError } from './progress-photos-logic';
import { createClient } from '@supabase/supabase-js';
import { createGuardedFetch } from './request-limiter';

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

describe('progress photos error reporting', () => {
  it('a timeout or held read is not reported as a fault; a real failure still is', () => {
    expect(shouldReportPhotoError(photoErrorCode(timeout()), timeout())).toBe(false);
    expect(shouldReportPhotoError(photoErrorCode(noSignal()), noSignal())).toBe(false);
    const boom = new Error('boom');
    expect(shouldReportPhotoError(photoErrorCode(boom), boom)).toBe(true);
  });
});

describe('our own 20 s timeout on a password email, through the guarded fetch and a real auth client', () => {
  it('reads as a failed send, not offline (and not retried: ABORT_ERR is kept)', async () => {
    const never = ((_i: unknown, init?: RequestInit) =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    const guarded = createGuardedFetch(never, { max: 5, timeoutMs: 30 });
    const client = createClient('http://localhost:54321', 'anon-key', { global: { fetch: guarded.fetch }, auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await client.auth.resetPasswordForEmail('a@b.co');
    expect(error).not.toBeNull();
    expect(resetErrorCode(error)).toBe('reset_send_failed');
    // the same timeout at the fetch itself: still a network failure for retry logic, code ABORT_ERR
    const direct = await guarded.fetch('http://localhost:54321/auth/v1/recover', { method: 'POST' }).catch((e: unknown) => e as { code?: string; message: string });
    expect(direct).toMatchObject({ code: 'ABORT_ERR', message: 'The request timed out.' });
  });
});

describe('a timed-out token refresh keeps the saved session (real auth client, our guarded fetch)', () => {
  afterEach(() => vi.useRealTimers());
  it('the refresh fails as retryable and the session stays in storage', async () => {
    // supabase-js retries a retryable refresh with a growing pause, and must be done within 30 s: a fake clock runs through them.
    vi.useFakeTimers();
    const never = ((_i: unknown, init?: RequestInit) =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    const guarded = createGuardedFetch(never, { max: 5, timeoutMs: 30 });
    const store = new Map<string, string>();
    const storageKey = 'test-auth';
    const saved = { access_token: 'a.b.c', refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 100, user: { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } };
    store.set(storageKey, JSON.stringify(saved));
    const storage = { getItem: (k: string) => Promise.resolve(store.get(k) ?? null), setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)), removeItem: (k: string) => Promise.resolve(void store.delete(k)) };
    const client = createClient('http://localhost:54321', 'anon-key', { global: { fetch: guarded.fetch }, auth: { storageKey, storage, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } });
    const refresh = client.auth.refreshSession();
    await vi.advanceTimersByTimeAsync(30_000);
    const { error } = await refresh;
    expect(error).not.toBeNull();
    expect(error?.message).toBe('The request timed out.');
    expect(store.has(storageKey)).toBe(true);
    expect(JSON.parse(store.get(storageKey) ?? '{}')).toMatchObject({ refresh_token: 'r1' });
  });
});
