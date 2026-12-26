import { beforeEach, describe, expect, it, vi } from 'vitest';

type Button = { text: string; onPress?: () => void };
const { alert, signOut, unsent } = vi.hoisted(() => ({
  alert: vi.fn<(title: string, message?: string, buttons?: Button[]) => void>(),
  signOut: vi.fn<() => Promise<boolean>>(),
  unsent: { n: 0 },
}));
vi.mock('react-native', () => ({ Alert: { alert } }));
vi.mock('./sign-out', () => ({
  SIGN_OUT_FAILED: 'Couldn’t sign out. Try again.',
  signOutAndForget: signOut,
  unsentOnThisPhone: () => Promise.resolve(unsent.n),
}));

import { askToSignOut, okToLoseUnsent, signOutNow } from './sign-out-prompt';

beforeEach(() => {
  alert.mockReset();
  signOut.mockReset();
  unsent.n = 0;
});

describe('askToSignOut', () => {
  it('warns about unsent items before signing out', async () => {
    unsent.n = 2;
    await askToSignOut();
    const [title, message] = alert.mock.calls[0] ?? [];
    expect(title).toBe('Sign out of Sovafit?');
    expect(message).toContain('2 items haven’t been sent yet');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs out only when Sign out is tapped', async () => {
    signOut.mockResolvedValue(true);
    await askToSignOut();
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    buttons.find((b) => b.text === 'Sign out')?.onPress?.();
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });
});

describe('signOutNow', () => {
  it('says so when the sign-out did not take', async () => {
    signOut.mockResolvedValue(false);
    await expect(signOutNow()).resolves.toBe(false);
    expect(alert).toHaveBeenCalledWith('Couldn’t sign out. Try again.');
  });
  it('says nothing when it worked', async () => {
    signOut.mockResolvedValue(true);
    await expect(signOutNow()).resolves.toBe(true);
    expect(alert).not.toHaveBeenCalled();
  });
});

// "Sign out and continue" on the new-password page (app/app/reset.tsx) wipes the phone like Sign out does.
describe('okToLoseUnsent', () => {
  it('asks nothing when nothing is waiting on this phone', async () => {
    expect(await okToLoseUnsent()).toBe(true);
    expect(alert).not.toHaveBeenCalled();
  });

  it('gives the same warning as Sign out, and goes on only after "Sign out"', async () => {
    unsent.n = 1;
    const answer = okToLoseUnsent();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    const [title, message, buttons] = alert.mock.calls[0] ?? [];
    expect(title).toBe('Sign out of Sovafit?');
    expect(message).toContain('1 item hasn’t been sent yet');
    expect(message).toContain('Signing out deletes it from this phone.');
    expect(buttons?.map((b) => b.text)).toEqual(['Cancel', 'Sign out']);
    buttons?.[1]?.onPress?.();
    expect(await answer).toBe(true);
  });

  it('Cancel keeps the sign-in and everything on the phone', async () => {
    unsent.n = 3;
    const answer = okToLoseUnsent();
    await vi.waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    alert.mock.calls[0]?.[2]?.[0]?.onPress?.();
    expect(await answer).toBe(false);
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe('the new-password page', () => {
  it('"Sign out and continue" asks before it wipes the phone', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../app/app/reset.tsx', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('async function signOutFirst()'), src.indexOf('async function submit()'));
    expect(body.indexOf('await okToLoseUnsent()')).toBeGreaterThan(-1);
    expect(body.indexOf('await okToLoseUnsent()')).toBeLessThan(body.indexOf('signOutAndForget()'));
  });
});
