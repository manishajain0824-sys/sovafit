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

describe('createFollowUpReads: the reads a chat makes by itself after a failed one', () => {
  // The pieces as use-messages wires them, on one pretend clock. `refetch` follows the hook's own, line for line.
  const make = async (retryMs = 2300) => {
    const { createCatchUp, createFollowUpReads } = await import('./shared-read');
    const { createLoadGate } = await import('./backoff');
    let t = 1_000_000;
    const timers: { at: number; run: () => void }[] = [];
    const gate = createLoadGate({ minGapMs: 10_000, backoff: { baseMs: 2000, maxMs: 60000, random: () => 0 }, now: () => t });
    const catchUp = createCatchUp();
    const followUp = createFollowUpReads({
      catchUp,
      gate,
      setTimer: (run, ms) => {
        const timer = { at: t + ms, run };
        timers.push(timer);
        return timer;
      },
      clearTimer: (timer) => {
        const i = timers.indexOf(timer as (typeof timers)[number]);
        if (i >= 0) timers.splice(i, 1);
      },
    });
    // What the server does with the next reads: 'ok', 'offline' (no signal) or 'slow' (503/504/timeout).
    let answers: ('ok' | 'offline' | 'slow')[] = [];
    const reads: number[] = [];
    const refetch = () => {
      catchUp.started();
      gate.started();
      followUp.started();
      reads.push(t - 1_000_000);
      const answer = answers.shift() ?? 'ok';
      if (answer === 'ok') {
        gate.succeeded();
        followUp.succeeded();
        if (catchUp.ended()) refetch();
        return;
      }
      gate.failed();
      if (answer === 'slow') followUp.failedSlow(refetch, retryMs);
      if (catchUp.ended()) refetch();
    };
    const advance = (ms: number) => {
      const end = t + ms;
      for (;;) {
        const next = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        t = next.at;
        next.run();
      }
      t = end;
    };
    return { followUp, refetch, reads, advance, waiting: () => timers.length, serve: (...next: typeof answers) => (answers = next) };
  };

  it('a join with nothing running and no failure: read now, nothing waits', async () => {
    const { followUp, refetch, reads, waiting } = await make();
    followUp.joined(refetch);
    expect(reads).toEqual([0]);
    expect(waiting()).toBe(0);
  });

  it('a join during the wait after a failed read is remembered: read once, when the wait ends', async () => {
    const { followUp, refetch, reads, advance, serve } = await make();
    serve('offline');
    refetch(); // fails: wait 2 s
    advance(500);
    followUp.joined(refetch);
    expect(reads).toEqual([0]);
    advance(1499);
    expect(reads).toEqual([0]);
    advance(1);
    expect(reads).toEqual([0, 2000]);
    advance(120_000);
    expect(reads).toEqual([0, 2000]);
  });

  it('two joins during one wait: still one read', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make();
    serve('offline');
    refetch();
    followUp.joined(refetch);
    followUp.joined(refetch);
    expect(waiting()).toBe(1);
    advance(60_000);
    expect(reads).toEqual([0, 2000]);
  });

  it('a read that starts meanwhile stands in for the remembered join (it asks the server after it)', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make();
    serve('offline');
    refetch();
    followUp.joined(refetch);
    advance(1000);
    refetch(); // the person pulled
    expect(waiting()).toBe(0);
    advance(60_000);
    expect(reads).toEqual([0, 1000]);
  });

  it('never a loop: when the remembered read fails too, nothing is tried again by itself', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make();
    serve('offline', 'offline');
    refetch();
    followUp.joined(refetch);
    advance(2000);
    expect(reads).toEqual([0, 2000]);
    expect(waiting()).toBe(0);
    advance(600_000);
    expect(reads).toEqual([0, 2000]);
  });

  it('a slow server: one delayed retry, and no second one when that fails too', async () => {
    const { refetch, reads, advance, waiting, serve } = await make();
    serve('slow', 'slow');
    refetch();
    expect(waiting()).toBe(1);
    advance(2300);
    expect(reads).toEqual([0, 2300]);
    expect(waiting()).toBe(0);
    advance(600_000);
    expect(reads).toEqual([0, 2300]);
  });

  it('a slow server and a join during the wait, the join\'s turn first: ONE read, the delayed retry is dropped', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make(2300); // gate opens at 2000, retry at 2300
    serve('slow');
    refetch();
    advance(500);
    followUp.joined(refetch);
    expect(waiting()).toBe(2);
    advance(1500);
    expect(reads).toEqual([0, 2000]);
    expect(waiting()).toBe(0);
    advance(60_000);
    expect(reads).toEqual([0, 2000]);
  });

  it('the same, the delayed retry\'s turn first: ONE read, the remembered join is dropped', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make(1800); // retry at 1800, gate opens at 2000
    serve('slow');
    refetch();
    advance(500);
    followUp.joined(refetch);
    advance(1300);
    expect(reads).toEqual([0, 1800]);
    expect(waiting()).toBe(0);
    advance(60_000);
    expect(reads).toEqual([0, 1800]);
  });

  it('both orders when that one read fails as well: still nothing more by itself', async () => {
    for (const retryMs of [1800, 2300]) {
      const { followUp, refetch, reads, advance, waiting, serve } = await make(retryMs);
      serve('slow', 'slow');
      refetch();
      advance(500);
      followUp.joined(refetch);
      advance(600_000);
      expect(reads).toHaveLength(2);
      expect(waiting()).toBe(0);
    }
  });

  it('after a read that worked, a slow server gets its one delayed retry again', async () => {
    const { refetch, reads, advance, serve } = await make();
    serve('slow', 'ok', 'slow', 'ok');
    refetch();
    advance(2300);
    advance(60_000);
    refetch();
    advance(2300);
    expect(reads).toEqual([0, 2300, 62_300, 64_600]);
  });

  it('leaving the chat forgets both', async () => {
    const { followUp, refetch, reads, advance, waiting, serve } = await make();
    serve('slow');
    refetch();
    followUp.joined(refetch);
    expect(waiting()).toBe(2);
    followUp.clear();
    expect(waiting()).toBe(0);
    advance(60_000);
    expect(reads).toEqual([0]);
  });
});
