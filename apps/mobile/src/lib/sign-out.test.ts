import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeSession = { user: { id: string } } | null;
const { calls, store, session } = vi.hoisted(() => {
  const session: { current: FakeSession } = { current: { user: { id: 'u1' } } };
  return { calls: [] as string[], store: new Map<string, string>(), session };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getAllKeys: () => Promise.resolve([...store.keys()]),
    multiRemove: (keys: string[]) => {
      calls.push('forget');
      for (const k of keys) store.delete(k);
      return Promise.resolve();
    },
  },
}));
vi.mock('./outbox-files', () => ({
  deleteAllLocalPhotos: () => {
    calls.push('photos');
  },
}));
vi.mock('./analytics/client', () => ({ resetAnalytics: () => undefined }));
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: session.current } }),
      signOut: () => {
        calls.push('signOut');
        session.current = null;
        return Promise.resolve({ error: null });
      },
    },
  },
}));
vi.mock('./push', () => ({
  unregisterDevice: () => {
    calls.push('unregister');
    return new Promise<void>(() => undefined); // never settles: no signal
  },
  setBadge: () => undefined,
}));

import { signOutAndForget } from './sign-out';

beforeEach(() => {
  calls.length = 0;
  store.clear();
  session.current = { user: { id: 'u1' } };
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('signOutAndForget', () => {
  it('unregister runs before signOut and never blocks it', async () => {
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toEqual(['unregister']);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(calls.filter((c) => c === 'unregister' || c === 'signOut')).toEqual(['unregister', 'signOut']);
  });

  it('removes every saved key of the app (queues and form answers too) and the queued photo files, keeping phone settings', async () => {
    for (const k of [
      'caltracker.form.u1.f1',
      'caltracker.formQueue.u1',
      'caltracker.messageOutbox.u1',
      'caltracker.foodQueue.u1.w1',
      'caltracker.activeLog.u1.pending',
      'caltracker.todayLogs.u1',
      'caltracker.appearance',
      'sb-x-auth-token',
    ])
      store.set(k, '[]');
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await done;
    expect([...store.keys()].sort()).toEqual(['caltracker.appearance', 'sb-x-auth-token']);
    expect(calls).toContain('photos');
  });

  it('sweeps again once signed out, so a queue that saved during sign-out does not survive', async () => {
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await done;
    store.set('caltracker.messageOutbox.u1', '[{}]'); // a late write from a screen still closing
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.has('caltracker.messageOutbox.u1')).toBe(false);
  });

  it('the late sweep does nothing once someone has signed in again', async () => {
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await done;
    session.current = { user: { id: 'u2' } };
    store.set('caltracker.today.name.u2', '"Ana"');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.has('caltracker.today.name.u2')).toBe(true);
  });
});
