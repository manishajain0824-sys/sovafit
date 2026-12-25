import { beforeEach, describe, expect, it, vi } from 'vitest';

// Setting the password and saving the agreement: the order, and that neither undoes the other.
const calls: string[] = [];
const now = Math.floor(Date.now() / 1000);
let passwordError: { code: string } | null = null;
const INVITED = '2026-12-25T10:00:00Z';
const step = <T>(name: string, value: T): Promise<T> => {
  calls.push(name);
  return Promise.resolve(value);
};
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      auth: {
        getClaims: () => Promise.resolve({ data: { claims: { sub: 'u1', session_id: 's1', amr: [{ method: 'otp', timestamp: now }] } } }),
        updateUser: () => step('password', { data: { user: { invited_at: INVITED } }, error: passwordError }),
        signOut: () => step('sign out others', { error: null }),
      },
    }),
}));
vi.mock('@/lib/coach-security/landing', () => ({ landingPath: () => step('next page', '/security/setup') }));
vi.mock('@/lib/coach-security/store', () => ({ bumpEpoch: () => step('end trusted devices', undefined), logEvent: () => step('log', undefined) }));
vi.mock('@/lib/coach-security/server', () => ({
  sessionClaims: (c: { sub: string; session_id: string; amr: unknown }) => ({ userId: c.sub, sessionId: c.session_id, amr: c.amr }),
}));
vi.mock('@/lib/coach-security/rule', () => ({ linkSignInFresh: () => true }));
vi.mock('@/lib/join-consent', () => ({
  setPasswordSource: (_db: unknown, id: string, invitedAt: unknown) => step(`source ${id} ${String(invitedAt)}`, 'coach_invite'),
  saveSetPasswordAgreement: (_db: unknown, id: string, shown: unknown, source: unknown) => step(`agreement ${id} ${String(shown)} ${String(source)}`, undefined),
}));

import { SHOWN_FIELD } from '@/lib/agreement-texts';
import { setPassword } from './actions';

const form = (o: { confirm?: string; shown?: string } = {}) => {
  const f = new FormData();
  f.set('password', 'a-good-long-password');
  f.set('confirm', o.confirm ?? 'a-good-long-password');
  if (o.shown) f.set(SHOWN_FIELD, o.shown);
  return f;
};

beforeEach(() => {
  calls.length = 0;
  passwordError = null;
});

describe('setPassword', () => {
  it('saves the agreement last, once every other session is out; who they are is read before our own step changes it', async () => {
    await expect(setPassword({ code: null }, form({ shown: 'S' }))).rejects.toThrow('REDIRECT /security/setup');
    expect(calls).toEqual([
      'password',
      `source u1 ${INVITED}`,
      'sign out others',
      'end trusted devices',
      'log',
      'next page',
      'agreement u1 S coach_invite',
    ]);
  });
  it('a page without the sentence saves nothing', async () => {
    await expect(setPassword({ code: null }, form())).rejects.toThrow('REDIRECT');
    expect(calls).toEqual(['password', 'sign out others', 'end trusted devices', 'log', 'next page']);
  });
  it('a refused password records nothing', async () => {
    expect(await setPassword({ code: null }, form({ shown: 'S', confirm: 'different-password' }))).toEqual({ code: 'password_mismatch' });
    passwordError = { code: 'same_password' };
    expect(await setPassword({ code: null }, form({ shown: 'S' }))).toEqual({ code: 'password_reused' });
    expect(calls).toEqual(['password']);
  });
});
