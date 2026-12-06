import type { Session } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSession = vi.fn<() => Promise<{ data: { session: Session | null } }>>();
let listener: ((event: string, session: Session | null) => void) | null = null;
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: () => getSession(),
      onAuthStateChange: (fn: (event: string, session: Session | null) => void) => {
        listener = fn;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
  },
}));

const session = (id: string) => ({ user: { id } }) as unknown as Session;

beforeEach(() => {
  vi.resetModules();
  listener = null;
  getSession.mockReset();
  getSession.mockResolvedValue({ data: { session: session('stored-user') } });
});

describe('myUserId (no session read per request)', () => {
  it('reads the stored session only until supabase-js reports one', async () => {
    const { myUserId, myUserIdNow } = await import('./me');
    expect(myUserIdNow()).toBeNull();
    expect(await myUserId()).toBe('stored-user');
    expect(getSession).toHaveBeenCalledTimes(1);
    listener!('INITIAL_SESSION', session('user-a'));
    for (let i = 0; i < 10; i++) expect(await myUserId()).toBe('user-a');
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(myUserIdNow()).toBe('user-a');
  });

  it('follows sign-out and an account switch at once', async () => {
    const { myUserId, requireMyId } = await import('./me');
    listener!('SIGNED_IN', session('user-a'));
    expect(await myUserId()).toBe('user-a');
    listener!('SIGNED_OUT', null);
    expect(await myUserId()).toBeNull();
    await expect(requireMyId()).rejects.toThrow('You are signed out. Sign in again.');
    expect(getSession).not.toHaveBeenCalled();
    listener!('SIGNED_IN', session('user-b'));
    expect(await requireMyId()).toBe('user-b');
  });

  it('throws the caller’s own error when signed out', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const { requireMyId } = await import('./me');
    class Mine extends Error {}
    await expect(requireMyId(() => new Mine('nope'))).rejects.toBeInstanceOf(Mine);
  });
});
