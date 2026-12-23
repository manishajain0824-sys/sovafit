// The ref search gate as the Add food hook uses it (createRefSearchGate): regions change mid-search, and a search that hangs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RefFood } from '@caltracker/shared';
import { createRefSearchGate } from './food-search-flow';

type Call = { q: string; regions: readonly string[] | null; resolve: (v: RefFood[]) => void };
const food = (name: string) => ({ name }) as unknown as RefFood;
function setup() {
  const calls: Call[] = [];
  const search = vi.fn((q: string, regions: readonly string[] | null) => new Promise<RefFood[]>((resolve) => calls.push({ q, regions, resolve })));
  return { calls, search, gate: createRefSearchGate(search) };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('createRefSearchGate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('same text with new regions while it runs: searches again with the new regions, newest answer wins', async () => {
    const { calls, search, gate } = setup();
    let first = true;
    const p1 = gate.search('dal', () => first, undefined); // regions still loading
    first = false; // the effect re-ran with the saved regions
    const p2 = gate.search('dal', () => true, ['IN']);
    await flush();
    expect(search).toHaveBeenCalledTimes(1);
    calls[0].resolve([food('old')]);
    await expect(p1).resolves.toEqual([food('old')]);
    await flush();
    expect(search).toHaveBeenCalledTimes(2);
    expect(calls[1].regions).toEqual(['IN']);
    calls[1].resolve([food('new')]);
    await expect(p2).resolves.toEqual([food('new')]);
  });

  it('same text and same regions while it runs: not searched twice', async () => {
    const { calls, search, gate } = setup();
    void gate.search('dal', () => true, ['IN']);
    const p2 = gate.search('dal', () => true, ['IN']);
    await flush();
    calls[0].resolve([food('a')]);
    await expect(p2).resolves.toEqual([food('a')]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('a search that never returns: the newest starts after 3 s, its answer is used, the late old answer is dropped', async () => {
    const { calls, search, gate } = setup();
    const p1 = gate.search('ka', () => true, null).then(() => 'old-delivered', () => 'old-dropped');
    const p2 = gate.search('kadhi', () => true, null);
    await vi.advanceTimersByTimeAsync(2900);
    expect(search).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(search).toHaveBeenCalledTimes(2);
    expect(calls[1].q).toBe('kadhi');
    calls[1].resolve([food('new')]);
    await expect(p2).resolves.toEqual([food('new')]);
    calls[0].resolve([food('late-old')]); // arrives after the newer answer
    await flush();
    expect(await p1).toBe('old-dropped');
  });

  it('two hung searches: when one ends the third starts, and not before (cap of 2 holds)', async () => {
    const { calls, search, gate } = setup();
    void gate.search('ka', () => true, null);
    await vi.advanceTimersByTimeAsync(3100);
    void gate.search('kad', () => true, null);
    await flush();
    expect(search).toHaveBeenCalledTimes(2);
    const p3 = gate.search('kadh', () => true, null);
    await vi.advanceTimersByTimeAsync(10000);
    expect(search).toHaveBeenCalledTimes(2);
    calls[0].resolve([]); // an old one ends
    await flush();
    expect(search).toHaveBeenCalledTimes(3);
    expect(calls[2].q).toBe('kadh');
    calls[2].resolve([food('x')]);
    await expect(p3).resolves.toEqual([food('x')]);
  });

  it('never more than two in flight', async () => {
    const { search, gate } = setup();
    void gate.search('ka', () => true, null);
    await vi.advanceTimersByTimeAsync(3100);
    void gate.search('kad', () => true, null); // second starts at once (first is slow)
    await flush();
    void gate.search('kadh', () => true, null);
    await vi.advanceTimersByTimeAsync(10000);
    expect(search).toHaveBeenCalledTimes(2);
  });
});
