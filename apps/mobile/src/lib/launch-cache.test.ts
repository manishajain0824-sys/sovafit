import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void store.delete(k)),
  },
}));

let signedIn: string | null = 'u1';
vi.mock('./me', () => ({ isSignedInAs: (id: string) => signedIn === id }));

import { cacheClaim, claimCacheKey, parseCachedClaim, parseStoredSession, readCachedClaim } from './launch-cache';

beforeEach(() => {
  store.clear();
  signedIn = 'u1';
});

describe('parseStoredSession (drawing the app before the token refresh)', () => {
  const session = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u1' } };

  it('reads the session supabase-js saved', () => {
    expect(parseStoredSession(JSON.stringify(session))?.user.id).toBe('u1');
  });

  it('anything else is no session (signed out as before), never a crash', () => {
    expect(parseStoredSession(null)).toBeNull();
    expect(parseStoredSession('')).toBeNull();
    expect(parseStoredSession('{bad')).toBeNull();
    expect(parseStoredSession('null')).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, user: null }))).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, user: { id: '' } }))).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, refresh_token: undefined }))).toBeNull();
  });
});

describe('the coach link saved on the phone', () => {
  const ws = { workspaceId: 'ws1', workspaceName: 'Luca Fitness' };

  it('is saved per user under the Today prefix (forgotten on Sign out)', () => {
    expect(claimCacheKey('u1')).toBe('caltracker.today.claim.u1');
  });

  it('round-trips, per user', async () => {
    await cacheClaim('u1', ws);
    expect(await readCachedClaim('u1')).toEqual(ws);
    expect(await readCachedClaim('u2')).toBeNull();
  });

  it('a check answering after Sign out or an account switch saves nothing (review M3)', async () => {
    signedIn = 'u2';
    await cacheClaim('u1', ws);
    signedIn = null;
    await cacheClaim('u1', ws);
    expect(store.size).toBe(0);
  });

  it('a check with no coach (removed, coach account, not joined) forgets it, so the next launch waits for the check', async () => {
    await cacheClaim('u1', ws);
    await cacheClaim('u1', null);
    expect(store.has(claimCacheKey('u1'))).toBe(false);
    expect(await readCachedClaim('u1')).toBeNull();
  });

  it('unreadable or another shape counts as none', () => {
    expect(parseCachedClaim(null)).toBeNull();
    expect(parseCachedClaim('nope')).toBeNull();
    expect(parseCachedClaim('null')).toBeNull();
    expect(parseCachedClaim(JSON.stringify({ workspaceName: 'x' }))).toBeNull();
    expect(parseCachedClaim(JSON.stringify({ workspaceId: 'ws1' }))).toEqual({ workspaceId: 'ws1', workspaceName: '' });
  });
});
