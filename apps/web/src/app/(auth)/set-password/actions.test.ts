import { beforeEach, expect, it, vi } from 'vitest';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';

// Set password (reset or invite link): whoever knew the old password is out, also when Supabase Auth stops answering
// halfway.

const down = new AuthRetryableFetchError('fetch failed', 503);
const getClaims = vi.fn();
const updateUser = vi.fn();
const signOut = vi.fn();
const bumpEpoch = vi.fn();
const logEvent = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ auth: { getClaims, updateUser, signOut } }) }));
vi.mock('@/lib/coach-security/store', () => ({ bumpEpoch, logEvent }));
vi.mock('@/lib/coach-security/server', () => ({ sessionClaims: (c: unknown) => c }));
vi.mock('@/lib/coach-security/landing', () => ({ landingPath: () => Promise.resolve('/security/verify') }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const { setPassword } = await import('./actions');

const save = () => {
  const form = new FormData();
  form.set('password', 'a long new password');
  form.set('confirm', 'a long new password');
  return setPassword({ code: null }, form);
};

beforeEach(() => {
  vi.clearAllMocks();
  const claims = { userId: 'u1', sessionId: 's1', amr: [{ method: 'otp', timestamp: Math.floor(Date.now() / 1000) }] };
  getClaims.mockResolvedValueOnce({ data: { claims }, error: null }).mockResolvedValue({ data: null, error: down });
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
});

it('ends the other sessions and the trusted devices, also when the session can\'t be asked for again', async () => {
  await expect(save()).rejects.toThrow('redirect /security/verify');
  expect(signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(bumpEpoch.mock.calls).toEqual([['u1', 's1']]);
  expect(logEvent).toHaveBeenCalledWith('u1', 'password_changed', { via: 'email_link' });
});

it('no answer to ending the other sessions: asked once more, and the trusted devices end anyway', async () => {
  signOut.mockResolvedValue({ error: down });
  await expect(save()).rejects.toThrow('redirect /security/verify');
  expect(signOut).toHaveBeenCalledTimes(2);
  expect(bumpEpoch).toHaveBeenCalledOnce();
});

it('no answer to the new password itself (it may be saved): the other sessions and the trusted devices end, and the page says try again', async () => {
  updateUser.mockResolvedValue({ error: down });
  expect(await save()).toEqual({ code: 'coach_gate_unavailable' });
  expect(signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(bumpEpoch.mock.calls).toEqual([['u1', 's1']]);
  expect(logEvent.mock.calls).toEqual([['u1', 'password_changed', { via: 'email_link', confirmed: false }]]);
});

it('a refused password changes nothing', async () => {
  updateUser.mockResolvedValue({ error: new AuthApiError('same', 422, 'same_password') });
  expect(await save()).toEqual({ code: 'password_reused' });
  expect(bumpEpoch).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
});
