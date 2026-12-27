import { describe, expect, it } from 'vitest';
import { backoffDelay, createBackoff, createLoadGate, isServerBusy, SERVER_BUSY } from './backoff';

describe('backoffDelay', () => {
  it('doubles from the base and never passes the cap', () => {
    const o = { baseMs: 1000, maxMs: 60000, random: () => 0 };
    expect([0, 1, 2, 3].map((n) => backoffDelay(n, o))).toEqual([1000, 2000, 4000, 8000]);
    expect(backoffDelay(30, o)).toBe(60000);
    expect(backoffDelay(1e9, { ...o, random: () => 0.999 })).toBeLessThanOrEqual(60000);
  });
  it('adds up to 25% jitter but stays under the cap', () => {
    expect(backoffDelay(1, { baseMs: 1000, maxMs: 60000, random: () => 0.5 })).toBe(2250);
    expect(backoffDelay(10, { baseMs: 1000, maxMs: 60000, random: () => 1 })).toBe(60000);
  });
});

describe('createBackoff', () => {
  it('grows on each failure and resets on success', () => {
    const b = createBackoff({ baseMs: 1000, maxMs: 4000, random: () => 0 });
    expect([b.failed(), b.failed(), b.failed(), b.failed()]).toEqual([1000, 2000, 4000, 4000]);
    b.succeeded();
    expect(b.failed()).toBe(1000);
  });
});

describe('createLoadGate', () => {
  const make = () => {
    let t = 1_000_000;
    const gate = createLoadGate({ minGapMs: 10_000, backoff: { baseMs: 2000, maxMs: 60000, random: () => 0 }, now: () => t });
    return { gate, advance: (ms: number) => (t += ms) };
  };
  it('lets the first load through and blocks a second inside the gap', () => {
    const { gate, advance } = make();
    expect(gate.allow()).toBe(true);
    gate.started();
    advance(9_000);
    expect(gate.allow()).toBe(false);
    advance(1_001);
    expect(gate.allow()).toBe(true);
  });
  it('after repeated failures waits the growing backoff, past the gap', () => {
    const { gate, advance } = make();
    for (let i = 0; i < 6; i++) {
      gate.started();
      gate.failed();
    }
    advance(20_000);
    expect(gate.allow()).toBe(false); // 6th failure waits 60 s (capped)
    advance(40_001);
    expect(gate.allow()).toBe(true);
  });
  it('success clears the backoff', () => {
    const { gate, advance } = make();
    for (let i = 0; i < 6; i++) {
      gate.started();
      gate.failed();
    }
    gate.started();
    gate.succeeded();
    advance(10_001);
    expect(gate.allow()).toBe(true);
  });
  it('a first failure only adds its short backoff on top of the gap', () => {
    const { gate, advance } = make();
    gate.started();
    gate.failed(); // 2 s, inside the 10 s gap
    advance(10_001);
    expect(gate.allow()).toBe(true);
  });
  it('a channel join (afterFailureOnly) ignores the gap but not the failure backoff', () => {
    const { gate, advance } = make();
    gate.started();
    advance(1_000);
    expect(gate.allow()).toBe(false); // inside the gap
    expect(gate.allow({ afterFailureOnly: true })).toBe(true); // a drop right after a read still catches up
    gate.failed(); // 2 s backoff
    expect(gate.allow({ afterFailureOnly: true })).toBe(false);
    advance(2_001);
    expect(gate.allow({ afterFailureOnly: true })).toBe(true);
  });
  it('a pull to refresh (force) is never blocked', () => {
    const { gate } = make();
    gate.started();
    expect(gate.allow({ force: true })).toBe(true);
  });
});

describe('isServerBusy', () => {
  it.each([
    [{ status: 504 }, true],
    [{ status: 503 }, true],
    [{ status: 429 }, true],
    [{ code: 'PGRST003' }, true],
    [new Error('Request timed out'), true],
    [Object.assign(new Error('x'), { name: 'AbortError' }), true],
    [new Error('Could not load groups: Timed out acquiring connection (PGRST003)'), true],
    [{ status: 400 }, false],
    [new Error('Network request failed'), false],
    [null, false],
  ])('%j -> %s', (e, want) => expect(isServerBusy(e)).toBe(want));
  it('has the neutral copy', () => expect(SERVER_BUSY).toBe('Server busy, try again in a moment'));
});

describe('createLoadGate: how long the wait after a failed read still lasts', () => {
  it('nothing to wait for before a failure and after a success; the rest of the back-off in between', () => {
    let t = 1_000_000;
    const gate = createLoadGate({ minGapMs: 10_000, backoff: { baseMs: 2000, maxMs: 60000, random: () => 0 }, now: () => t });
    expect(gate.waitMs()).toBe(0);
    gate.started();
    gate.failed();
    expect(gate.waitMs()).toBe(2000);
    t += 1500;
    expect(gate.waitMs()).toBe(500);
    t += 600;
    expect(gate.waitMs()).toBe(0);
    gate.started();
    gate.failed();
    expect(gate.waitMs()).toBe(4000);
    gate.succeeded();
    expect(gate.waitMs()).toBe(0);
  });
});
