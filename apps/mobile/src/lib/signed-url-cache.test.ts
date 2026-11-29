import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let me: string | null = 'u1';
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
  },
}));
let switchedTo: string | null | undefined;
vi.mock('./me', () => ({ myUserIdNow: () => me, isSignedInAs: (id: string) => (switchedTo === undefined ? me : switchedTo) === id }));

import { MAX_SAVED, RESIGN_AFTER_MS, loadSaved, parseEntries, pick, remember, resetForTests, serializeEntries, signedNow, signedUrlsKey, type SignedEntry } from './signed-url-cache';

const T = 1_700_000_000_000;
const k = (bucket: string, path: string) => `${bucket}\u0000${path}`;

beforeEach(() => {
  store.clear();
  me = 'u1';
  switchedTo = undefined;
  resetForTests();
  vi.useFakeTimers();
  vi.setSystemTime(T);
});
afterEach(() => vi.useRealTimers());

describe('pick: one link per storage path for its lifetime', () => {
  const entries = new Map<string, SignedEntry>([
    [k('avatars', 'a'), { url: 'https://x/a?token=1', at: T }],
    [k('avatars', 'old'), { url: 'https://x/old?token=1', at: T - RESIGN_AFTER_MS - 1 }],
    [k('community', 'a'), { url: 'https://x/ca?token=1', at: T }],
  ]);

  it('reuses a link made less than 50 minutes ago; older or missing ones are signed again', () => {
    expect(pick(entries, 'avatars', ['a', 'old', 'new'], T + 1000)).toEqual({ hits: { a: 'https://x/a?token=1' }, stale: ['old', 'new'] });
  });

  it('keeps buckets apart', () => {
    expect(pick(entries, 'community', ['a'], T).hits).toEqual({ a: 'https://x/ca?token=1' });
  });

  it('a link “from the future” (the clock moved back) is signed again', () => {
    expect(pick(entries, 'avatars', ['a'], T - 1).stale).toEqual(['a']);
  });
});

describe('saved on the phone', () => {
  it('round-trips only links still usable, newest first, at most MAX_SAVED', () => {
    const entries = new Map<string, SignedEntry>();
    for (let i = 0; i < MAX_SAVED + 10; i++) entries.set(k('b', `p${i}`), { url: `https://x/p${i}`, at: T - i });
    entries.set(k('b', 'expired'), { url: 'https://x/e', at: T - RESIGN_AFTER_MS - 5 });
    const back = parseEntries(serializeEntries(entries, T), T);
    expect(back.size).toBe(MAX_SAVED);
    expect(back.has(k('b', 'p0'))).toBe(true);
    expect(back.has(k('b', 'expired'))).toBe(false);
  });

  it('unreadable, other-shaped or non-http values count as none', () => {
    expect(parseEntries(null, T).size).toBe(0);
    expect(parseEntries('{', T).size).toBe(0);
    expect(parseEntries(JSON.stringify({ v: 1, entries: [['k', 'javascript:alert(1)', T], ['k2', 'https://ok', 'x'], 'junk'] }), T).size).toBe(0);
  });
});

describe('the live store', () => {
  it('a link made on one screen is reused on the next screen and after a relaunch', async () => {
    await loadSaved();
    remember('avatars', { 'u2/avatar-thumb.webp': 'https://x/u2?token=1' });
    expect(signedNow('avatars', ['u2/avatar-thumb.webp']).hits).toEqual({ 'u2/avatar-thumb.webp': 'https://x/u2?token=1' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.has(signedUrlsKey('u1'))).toBe(true);
    resetForTests(); // a new app run
    expect(signedNow('avatars', ['u2/avatar-thumb.webp']).stale).toEqual(['u2/avatar-thumb.webp']);
    await loadSaved();
    expect(signedNow('avatars', ['u2/avatar-thumb.webp']).hits).toEqual({ 'u2/avatar-thumb.webp': 'https://x/u2?token=1' });
  });

  it('is renewed once it is about to expire', async () => {
    await loadSaved();
    remember('avatars', { p: 'https://x/p?token=1' });
    vi.setSystemTime(T + RESIGN_AFTER_MS + 1);
    expect(signedNow('avatars', ['p']).stale).toEqual(['p']);
  });

  it('another account starts empty and never reads the last one’s links', async () => {
    await loadSaved();
    remember('avatars', { p: 'https://x/p?token=a' });
    await vi.advanceTimersByTimeAsync(1000);
    me = 'u2';
    expect(signedNow('avatars', ['p']).stale).toEqual(['p']);
    await loadSaved();
    expect(signedNow('avatars', ['p']).stale).toEqual(['p']);
  });

  it('signed out: kept in memory only, nothing saved', async () => {
    me = null;
    await loadSaved();
    remember('avatars', { p: 'https://x/p' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.size).toBe(0);
  });

  it('a save timer that fires after Sign out or a switch saves nothing (review M3)', async () => {
    await loadSaved();
    remember('avatars', { p: 'https://x/p' });
    switchedTo = 'u2'; // signed in as someone else before the timer fired
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.size).toBe(0);
  });
});
