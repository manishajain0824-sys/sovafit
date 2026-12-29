import { beforeEach, expect, it, vi } from 'vitest';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { errorMessage } from '@caltracker/shared';

// Profile > Change password: whoever knew the old password is out, also when the answer to the new one is lost.

const down = new AuthRetryableFetchError('fetch failed', 503);
const getClaims = vi.fn();
const updateUser = vi.fn();
const signOut = vi.fn();
const checkSignIn = vi.fn();
const bumpEpoch = vi.fn();
const logEvent = vi.fn();
const addTrustedDevice = vi.fn();
const setTrustedDevice = vi.fn();
const coach = { userId: 'u1', email: 'coach@example.test', security: { kind: 'secure', via: 'code' } };
vi.mock('@supabase/supabase-js', async (original) => ({
  ...(await original<object>()),
  createClient: () => ({ auth: { signInWithPassword: checkSignIn, signOut: () => Promise.resolve({ error: null }) } }),
}));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve(coach) }));
vi.mock('@/lib/supabase/keys', () => ({ supabasePublicKey: () => 'key' }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ auth: { getClaims, updateUser, signOut } }) }));
vi.mock('@/lib/coach-security/store', () => ({ bumpEpoch, logEvent, addTrustedDevice }));
vi.mock('@/lib/coach-security/server', () => ({ sessionClaims: (c: unknown) => c, setTrustedDevice }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()), cookies: () => Promise.resolve({}) }));

const { changePassword } = await import('./actions');
const save = () => changePassword({ current: 'the old password', next: 'a long new password', confirm: 'a long new password' });

beforeEach(() => {
  vi.clearAllMocks();
  coach.security.via = 'code';
  // Asked again later, there is no answer any more.
  getClaims.mockReset().mockResolvedValueOnce({ data: { claims: { userId: 'u1', sessionId: 's1' } }, error: null }).mockResolvedValue({ data: null, error: down });
  checkSignIn.mockResolvedValue({ error: null });
  updateUser.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  bumpEpoch.mockResolvedValue(7);
  setTrustedDevice.mockResolvedValue(new Date(0));
});

it('ends the other sessions and trusted devices, and keeps this session', async () => {
  expect(await save()).toEqual({ ok: true });
  expect(signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(bumpEpoch.mock.calls).toEqual([['u1', 's1']]);
  expect(logEvent.mock.calls).toEqual([['u1', 'password_changed']]);
  expect(addTrustedDevice).not.toHaveBeenCalled();
});

it('no answer to the new password (it may be saved): the others end all the same, and the coach reads that it may work', async () => {
  updateUser.mockResolvedValue({ error: down });
  coach.security.via = 'trusted_device';
  expect(await save()).toMatchObject({ ok: false, code: 'password_change_unconfirmed' });
  expect(errorMessage('password_change_unconfirmed')).toBe("We couldn't confirm the change. Your new password may already work.");
  expect(signOut.mock.calls).toEqual([[{ scope: 'others' }]]);
  expect(bumpEpoch.mock.calls).toEqual([['u1', 's1']]);
  expect(logEvent.mock.calls).toEqual([['u1', 'password_changed', { confirmed: false }]]);
  // This browser was trusted and stays so.
  expect(addTrustedDevice).toHaveBeenCalledOnce();
});

it('no answer to ending the other sessions: asked once more, and the trusted devices end anyway', async () => {
  signOut.mockResolvedValue({ error: down });
  expect(await save()).toEqual({ ok: true });
  expect(signOut).toHaveBeenCalledTimes(2);
  expect(bumpEpoch).toHaveBeenCalledOnce();
});

it.each([
  ['same_password', 'password_reused'],
  ['insufficient_aal', 'two_step_code_needed'],
  ['weak_password', 'password_change_failed'],
])('a refused password (%s) changes nothing', async (code, shown) => {
  updateUser.mockResolvedValue({ error: new AuthApiError('refused', 422, code) });
  expect(await save()).toMatchObject({ ok: false, code: shown });
  expect(signOut).not.toHaveBeenCalled();
  expect(bumpEpoch).not.toHaveBeenCalled();
  expect(logEvent).not.toHaveBeenCalled();
});

it('a wrong current password changes nothing', async () => {
  checkSignIn.mockResolvedValue({ error: new AuthApiError('no', 400, 'invalid_credentials') });
  expect(await save()).toMatchObject({ ok: false, code: 'password_current_wrong' });
  expect(updateUser).not.toHaveBeenCalled();
});
