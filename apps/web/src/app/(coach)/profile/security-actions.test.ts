import { expect, it, vi } from 'vitest';

const setCookie = vi.fn<(name: string, value: string, options?: object) => void>();
const steps: string[] = [];
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ set: setCookie, get: vi.fn(), delete: vi.fn() }),
  headers: () => Promise.resolve(new Headers({ host: 'coach.sovafit.app' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    steps.push(to);
    throw new Error('redirected');
  },
}));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u1' }) }));
vi.mock('@/lib/coach-security/server', () => ({ clearSessionStep: vi.fn(), clearTrustedDevice: vi.fn() }));
vi.mock('@/lib/coach-security/store', () => ({ bumpEpoch: vi.fn(), logEvent: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ auth: { signOut: (o: { scope: string }) => Promise.resolve(steps.push(o.scope)) } }),
}));

import { ENDED_SESSION_COOKIE } from '@/lib/ended-session';
import { signOutEverywhere } from './security-actions';

it('Sign out everywhere: ends every session, then the sign-in page hears the coach chose it in this browser', async () => {
  await expect(signOutEverywhere('u1')).rejects.toThrow('redirected');
  expect(steps).toEqual(['global', '/sign-in?error=signed-out']);
  expect(setCookie).toHaveBeenCalledWith(ENDED_SESSION_COOKIE, expect.stringMatching(/^u1\.chosen\./), expect.objectContaining({ httpOnly: true, secure: true, maxAge: 60 }));
});

it('asked on the page of another coach (the account was switched in another tab), or by an older page: not chosen by this one', async () => {
  for (const shownTo of ['u2', undefined as unknown as string]) {
    setCookie.mockClear();
    await expect(signOutEverywhere(shownTo)).rejects.toThrow('redirected');
    expect(setCookie).toHaveBeenCalledWith(ENDED_SESSION_COOKIE, expect.stringMatching(/^u1\.ended\./), expect.anything());
  }
});
