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

import { askToSignOut, signOutNow } from './sign-out-prompt';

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
