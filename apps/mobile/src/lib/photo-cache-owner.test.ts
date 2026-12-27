import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_CACHE_USER_KEY, createPhotoCacheOwner, photoImageSource } from './photo-cache-owner';

const store = new Map<string, string>();
const clear = vi.fn<() => Promise<boolean>>();
const storage = {
  getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
  setItem: (k: string, v: string) => {
    store.set(k, v);
    return Promise.resolve();
  },
};
const make = () => createPhotoCacheOwner({ storage, clear });

beforeEach(() => {
  store.clear();
  clear.mockReset();
  clear.mockResolvedValue(true);
});

describe('photoImageSource', () => {
  it('caches under the storage path, never the signed link', () => {
    const link = 'https://x.supabase.co/storage/v1/object/sign/community/w/a.jpg?token=SECRET';
    const s = photoImageSource(link, 'w/a.jpg');
    expect(s).toEqual({ uri: link, cacheKey: 'w/a.jpg' });
    expect(s.cacheKey).not.toContain('token');
  });
  it('does not cache on disk when the key is missing or looks like a link', () => {
    expect(photoImageSource('https://x/y?token=1', undefined)).toEqual({ uri: 'https://x/y?token=1', cachePolicy: 'none' });
    expect(photoImageSource('https://x/y?token=1', 'https://x/y?token=1')).toMatchObject({ cachePolicy: 'none' });
    expect(photoImageSource('https://x/y', 'a/b.jpg?token=1')).toMatchObject({ cachePolicy: 'none' });
  });
});

describe('createPhotoCacheOwner', () => {
  it('clears when another account used the cache (A to B), then remembers B', async () => {
    const o = make();
    await o.settle('A');
    clear.mockClear();
    await o.settle('B');
    expect(clear).toHaveBeenCalledOnce();
    expect(store.get(PHOTO_CACHE_USER_KEY)).toBe('B');
  });
  it('does not clear for the same user after a relaunch', async () => {
    store.set(PHOTO_CACHE_USER_KEY, 'A');
    await make().settle('A');
    expect(clear).not.toHaveBeenCalled();
  });
  it('clears once per user while the app runs, not on every call', async () => {
    const o = make();
    await o.settle('A');
    await o.settle('A');
    expect(clear).toHaveBeenCalledOnce();
  });
  it('clears when nobody is remembered (after sign-out, or a failed clear)', async () => {
    await make().settle('A');
    expect(clear).toHaveBeenCalledOnce();
  });
  it('same user signing in again after sign-out clears (the remembered id was forgotten)', async () => {
    const o = make();
    await o.settle('A');
    store.clear(); // Sign out removes every caltracker.* key
    o.signedOut();
    clear.mockClear();
    await o.settle('A');
    expect(clear).toHaveBeenCalledOnce();
  });
  it('waits for the clear before it resolves, so photos show only after it', async () => {
    let done = false;
    clear.mockImplementation(() => new Promise<boolean>((r) =>
        setTimeout(() => {
          done = true;
          r(true);
        }, 10),));
    await make().settle('B');
    expect(done).toBe(true);
  });
  it('a failed clear or storage never blocks or throws', async () => {
    clear.mockRejectedValue(new Error('boom'));
    const bad = { getItem: () => Promise.reject(new Error('r')), setItem: () => Promise.reject(new Error('w')) };
    await expect(createPhotoCacheOwner({ storage: bad, clear }).settle('A')).resolves.toBeUndefined();
  });
  it('a quick A then B never leaves A as the remembered user', async () => {
    const o = make();
    const a = o.settle('A');
    const b = o.settle('B');
    await Promise.all([a, b]);
    expect(store.get(PHOTO_CACHE_USER_KEY)).toBe('B');
    expect(clear).toHaveBeenCalledTimes(2);
  });
  it('a failed clear is not remembered: the next launch clears again', async () => {
    clear.mockResolvedValue(false);
    await make().settle('A');
    expect(store.has(PHOTO_CACHE_USER_KEY)).toBe(false);
    clear.mockResolvedValue(true);
    await make().settle('A'); // next launch: a new owner
    expect(clear).toHaveBeenCalledTimes(2);
    expect(store.get(PHOTO_CACHE_USER_KEY)).toBe('A');
  });
  it('a failed clear is tried once per run per user, not on every call', async () => {
    clear.mockResolvedValue(false);
    const o = make();
    await o.settle('A');
    await o.settle('A');
    expect(clear).toHaveBeenCalledOnce();
  });
  it('a failed clear is tried again after sign-out', async () => {
    clear.mockResolvedValue(false);
    const o = make();
    await o.settle('A');
    o.signedOut();
    await o.settle('A');
    expect(clear).toHaveBeenCalledTimes(2);
  });
  it('a clear that never finishes counts as not cleared after the limit: nothing remembered, next launch clears again', async () => {
    clear.mockImplementation(() => new Promise<boolean>(() => undefined));
    const wait = () => Promise.resolve();
    await expect(createPhotoCacheOwner({ storage, clear, wait }).settle('A')).resolves.toBeUndefined();
    expect(store.has(PHOTO_CACHE_USER_KEY)).toBe(false);
    clear.mockResolvedValue(true);
    await make().settle('A');
    expect(clear).toHaveBeenCalledTimes(2);
    expect(store.get(PHOTO_CACHE_USER_KEY)).toBe('A');
  });
  it('nobody signed in: nothing to do', async () => {
    await make().settle(null);
    expect(clear).not.toHaveBeenCalled();
  });
});
