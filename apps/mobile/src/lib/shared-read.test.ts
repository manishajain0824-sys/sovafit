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

  // The screens' wiring: a load that runs, a channel join that asks for another one, and what a failure owes.
  function screen(g: ReturnType<typeof createRecentGuard>, outcomes: boolean[]) {
    const runs: number[] = [];
    const run = (): boolean => {
      g.mark();
      runs.push(runs.length);
      return outcomes[runs.length - 1] ?? true;
    };
    const finish = (ok: boolean) => {
      if (ok) g.succeeded();
      else if (g.reset()) finish(run());
    };
    const join = () => {
      if (!g.recentlyRan()) finish(run());
    };
    return { runs, run, finish, join };
  }

  it('join skipped while a load runs, then the load fails: the reload runs once', () => {
    const s = screen(createRecentGuard(4000, () => 0), [false, true]);
    const ok = s.run();
    s.join(); // skipped
    expect(s.runs).toHaveLength(1);
    s.finish(ok);
    expect(s.runs).toHaveLength(2);
  });

  it('no loop: the reload fails too and nothing more runs', () => {
    const s = screen(createRecentGuard(4000, () => 0), [false, false, false]);
    s.finish(s.run()); // fails, owes nothing (no join was skipped)
    expect(s.runs).toHaveLength(1);
    const s2 = screen(createRecentGuard(4000, () => 0), [false, false, false]);
    const ok = s2.run();
    s2.join();
    s2.finish(ok);
    expect(s2.runs).toHaveLength(2);
  });

  it('failure with no skipped join does not reload; success keeps the dedupe and clears the flag', () => {
    const g = createRecentGuard(4000, () => 0);
    g.mark();
    expect(g.reset()).toBe(false);
    g.mark();
    expect(g.recentlyRan()).toBe(true); // a join is skipped
    g.succeeded();
    expect(g.recentlyRan()).toBe(true); // still deduped within the window
    g.succeeded();
    expect(g.reset()).toBe(false); // nothing owed after a success
  });

  it('a join after the failure runs on its own', () => {
    const g = createRecentGuard(4000, () => 0);
    g.mark();
    expect(g.reset()).toBe(false);
    expect(g.recentlyRan()).toBe(false);
  });
});

describe('createCatchUp', () => {
  it('a join with no read running: read now', async () => {
    const { createCatchUp } = await import('./shared-read');
    const c = createCatchUp();
    expect(c.joined()).toBe(true);
    c.started();
    expect(c.ended()).toBe(false);
  });

  it('a join while a read runs is not skipped: one catch-up is owed when that read ends, whatever its result', async () => {
    const { createCatchUp } = await import('./shared-read');
    const c = createCatchUp();
    c.started();
    expect(c.joined()).toBe(false);
    expect(c.joined()).toBe(false); // a second join owes no second catch-up
    expect(c.ended()).toBe(true);
    c.started(); // the catch-up itself
    expect(c.ended()).toBe(false);
  });

  it('with two reads running, the catch-up follows the last one to end', async () => {
    const { createCatchUp } = await import('./shared-read');
    const c = createCatchUp();
    c.started();
    c.started();
    expect(c.joined()).toBe(false);
    expect(c.ended()).toBe(false);
    expect(c.ended()).toBe(true);
    expect(c.joined()).toBe(true);
  });
});
