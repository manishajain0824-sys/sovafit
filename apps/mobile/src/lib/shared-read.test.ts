/* eslint-disable @typescript-eslint/require-await -- test doubles return promises without awaiting */
import { describe, expect, it, vi } from 'vitest';
import { createRecentGuard, createSharedRead } from './shared-read';

describe('createSharedRead', () => {
  it('shares one read between callers and within the ttl', async () => {
    let t = 0;
    const read = createSharedRead<number>(1000, () => t);
    const fn = vi.fn(async () => 7);
    const [a, b] = await Promise.all([read.get('u1', fn), read.get('u1', fn)]);
    expect([a, b]).toEqual([7, 7]);
    t = 500;
    await read.get('u1', fn);
    expect(fn).toHaveBeenCalledTimes(1);
    t = 1500;
    await read.get('u1', fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('keeps users apart', async () => {
    const read = createSharedRead<string>(1000, () => 0);
    expect(await read.get('a', async () => 'A')).toBe('A');
    expect(await read.get('b', async () => 'B')).toBe('B');
  });

  it('does not cache a failure', async () => {
    const read = createSharedRead<number>(1000, () => 0);
    await expect(read.get('u', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await read.get('u', async () => 2)).toBe(2);
  });

  it('invalidate and clear force a new read', async () => {
    const read = createSharedRead<number>(1000, () => 0);
    const fn = vi.fn(async () => 1);
    await read.get('u', fn);
    read.invalidate('u');
    await read.get('u', fn);
    read.clear();
    await read.get('u', fn);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('an invalidated in-flight read does not repopulate the cache', async () => {
    const read = createSharedRead<number>(1000, () => 0);
    let release!: (n: number) => void;
    const slow = read.get('u', () => new Promise<number>((r) => (release = r)));
    read.invalidate('u');
    release(1);
    await slow;
    const fn = vi.fn(async () => 2);
    expect(await read.get('u', fn)).toBe(2);
  });
});

describe('createRecentGuard', () => {
  it('skips a second run shortly after the first, then allows it again', () => {
    let t = 0;
    const g = createRecentGuard(3000, () => t);
    expect(g.recentlyRan()).toBe(false);
    g.mark();
    t = 2999;
    expect(g.recentlyRan()).toBe(true);
    t = 3000;
    expect(g.recentlyRan()).toBe(false);
  });

  it('a failed run (reset) lets the join reload run; a successful one still dedupes', () => {
    const g = createRecentGuard(4000, () => 0);
    g.mark();
    g.reset();
    expect(g.recentlyRan()).toBe(false);
    g.mark();
    expect(g.recentlyRan()).toBe(true);
  });
});
