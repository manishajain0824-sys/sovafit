import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveAddedLine, leaveFailedLine, lineTicket, takeFoodLine } from './food-added-line';

type FakeSession = { user: { id: string } } | null;
const { calls, store, session, signOutFails } = vi.hoisted(() => {
  const session: { current: FakeSession } = { current: { user: { id: 'u1' } } };
  return { calls: [] as string[], store: new Map<string, string>(), session, signOutFails: { current: false } };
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
const { photoCaches } = vi.hoisted(() => ({ photoCaches: { fails: false, hangs: false } }));
vi.mock('./clear-photo-cache', () => ({
  clearPhotoCaches: () => {
    calls.push('photoCaches');
    if (photoCaches.hangs) return new Promise<void>(() => undefined);
    return photoCaches.fails ? Promise.reject(new Error('x')) : Promise.resolve();
  },
}));
vi.mock('./analytics/client', () => ({ resetAnalytics: () => undefined }));
vi.mock('./log-notifications', () => ({
  clearAllLocalNotifications: () => {
    calls.push('notifications');
    return Promise.resolve();
  },
}));
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: session.current } }),
      signOut: () => {
        calls.push('signOut');
        if (!signOutFails.current) session.current = null;
        return Promise.resolve({ error: signOutFails.current ? { message: 'x' } : null });
      },
    },
  },
}));
vi.mock('./secure-storage', () => ({
  largeSecureStore: {
    forgetMemory: () => {
      calls.push('forgetMemory');
    },
  },
}));
vi.mock('./join-consent-api', () => ({ agreementQueue: { forget: () => void calls.push('forgetAgreements') } }));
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
  signOutFails.current = false;
  photoCaches.fails = false;
  photoCaches.hangs = false;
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

  it('signs out first and wipes only once the session is gone (also the scheduled notifications)', async () => {
    store.set('caltracker.form.u1.f1', '{}');
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(done).resolves.toBe(true);
    expect(calls.indexOf('signOut')).toBeLessThan(calls.indexOf('forget'));
    expect(calls).toContain('notifications');
    // The session kept in memory (build 18) is dropped too, so the next account never reads the last one's.
    expect(calls.indexOf('signOut')).toBeLessThan(calls.indexOf('forgetMemory'));
    // A yes to the agreements still waiting in memory goes with the account that gave it.
    expect(calls.indexOf('signOut')).toBeLessThan(calls.indexOf('forgetAgreements'));
  });

  it('drops the "Added …" line waiting for Food: the next account never sees it', async () => {
    const ticket = lineTicket();
    leaveAddedLine({ food: 'Oat Bar', mealId: 'm1', key: 'k1', meal: 'Lunch', day: '2026-12-24' });
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(done).resolves.toBe(true);
    expect(takeFoodLine()).toBeNull();
    // An add still on its way at sign-out that fails afterwards says nothing either.
    leaveFailedLine({ failed: { food: 'Oat Bar', item: { versionId: 'v', servingLabel: 'g', quantity: 1, key: 'k1' }, meal: 'Lunch', day: '2026-12-24', sentTo: null }, userId: 'u1', workspaceId: 'w1' }, ticket);
    expect(takeFoodLine()).toBeNull();
  });

  it('wipes nothing and returns false when the sign-out did not take', async () => {
    signOutFails.current = true;
    store.set('caltracker.form.u1.f1', '{}');
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(done).resolves.toBe(false);
    expect(store.has('caltracker.form.u1.f1')).toBe(true);
    expect(calls).not.toContain('forget');
    expect(calls).not.toContain('notifications');
    expect(calls).not.toContain('photos');
    expect(calls).not.toContain('forgetMemory');
    expect(calls).not.toContain('forgetAgreements');
  });

  it('empties the image caches too (coach exercise pictures sit on disk), and a failure there never stops the sign-out', async () => {
    photoCaches.fails = true;
    store.set('caltracker.coachPictures.u1.w1', '{}');
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await done).toBe(true);
    expect(calls).toContain('photoCaches');
    expect(calls).toContain('forget');
    expect(calls).toContain('photos');
  });

  it('empties the image caches last and does not wait for them forever', async () => {
    photoCaches.hangs = true;
    store.set('caltracker.form.u1.f1', '{}');
    const done = signOutAndForget();
    await vi.advanceTimersByTimeAsync(6_000);
    await expect(done).resolves.toBe(true);
    expect(store.has('caltracker.form.u1.f1')).toBe(false);
    expect(calls.indexOf('photos')).toBeGreaterThan(-1);
    expect(calls.indexOf('photoCaches')).toBeGreaterThan(calls.indexOf('photos'));
  });
});
