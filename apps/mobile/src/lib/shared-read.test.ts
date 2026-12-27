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

describe('createJoinRead: a channel join that the wait after a failed read refuses is remembered', () => {
  // The pieces as use-messages wires them, on one pretend clock.
  const make = async () => {
    const { createCatchUp, createJoinRead } = await import('./shared-read');
    const { createLoadGate } = await import('./backoff');
    let t = 1_000_000;
    const timers: { at: number; run: () => void }[] = [];
    const gate = createLoadGate({ minGapMs: 10_000, backoff: { baseMs: 2000, maxMs: 60000, random: () => 0 }, now: () => t });
    const catchUp = createCatchUp();
    const join = createJoinRead({
      catchUp,
      gate,
      setTimer: (run, ms) => {
        const timer = { at: t + ms, run };
        timers.push(timer);
        return timer;
      },
      clearTimer: (timer) => void timers.splice(timers.indexOf(timer as (typeof timers)[number]), 1),
    });
    const read = vi.fn();
    const advance = (ms: number) => {
      t += ms;
      for (const timer of timers.filter((x) => x.at <= t)) {
        timers.splice(timers.indexOf(timer), 1);
        timer.run();
      }
    };
    const failedRead = () => {
      catchUp.started();
      gate.started();
      gate.failed();
      catchUp.ended();
    };
    return { gate, catchUp, join, read, advance, failedRead, waiting: () => timers.length };
  };

  it('nothing running and no failure: read now, nothing waits', async () => {
    const { join, read, waiting } = await make();
    join.joined(read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(waiting()).toBe(0);
  });

  it('a join during the wait after a failed read is read once, when the wait ends', async () => {
    const { join, read, advance, failedRead } = await make();
    failedRead(); // wait: 2 s
    advance(500);
    join.joined(read);
    expect(read).not.toHaveBeenCalled();
    advance(1499);
    expect(read).not.toHaveBeenCalled();
    advance(1);
    expect(read).toHaveBeenCalledTimes(1);
    advance(120_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('two joins during one wait: still one read', async () => {
    const { join, read, advance, failedRead, waiting } = await make();
    failedRead();
    join.joined(read);
    join.joined(read);
    expect(waiting()).toBe(1);
    advance(2000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a read that succeeds meanwhile covers the join: nothing more is read', async () => {
    const { join, gate, read, advance, failedRead, waiting } = await make();
    failedRead();
    join.joined(read);
    gate.succeeded(); // the person pulled, and it worked
    join.covered();
    expect(waiting()).toBe(0);
    advance(60_000);
    expect(read).not.toHaveBeenCalled();
  });

  it('another read failed meanwhile: the join waits for that back-off too, then is read', async () => {
    const { join, read, advance, failedRead } = await make();
    failedRead(); // wait: 2 s
    join.joined(read);
    advance(1000);
    failedRead(); // a second failure: wait 4 s from here
    advance(1000);
    expect(read).not.toHaveBeenCalled();
    advance(2999);
    expect(read).not.toHaveBeenCalled();
    advance(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('never a loop: when the remembered read fails too, nothing is tried again by itself', async () => {
    const { join, read, advance, failedRead, waiting } = await make();
    failedRead();
    read.mockImplementation(failedRead);
    join.joined(read);
    advance(2000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(waiting()).toBe(0);
    advance(600_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('the wait ends while another read is running: one catch-up follows that read (createCatchUp), no second read', async () => {
    const { join, catchUp, read, advance, failedRead } = await make();
    failedRead();
    join.joined(read);
    catchUp.started(); // a read began just before the wait ended
    advance(2000);
    expect(read).not.toHaveBeenCalled();
    expect(catchUp.ended()).toBe(true);
  });

  it('leaving the chat forgets it', async () => {
    const { join, read, advance, failedRead } = await make();
    failedRead();
    join.joined(read);
    join.covered();
    advance(60_000);
    expect(read).not.toHaveBeenCalled();
  });
});
