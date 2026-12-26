import { afterEach, describe, expect, it, vi } from 'vitest';
import { createListWrites } from './list-writes';

afterEach(() => vi.useRealTimers());

describe('list writes: a page coming back into view waits for what the other page is still saving', () => {
  it('waits for a write in flight, landed or failed, and gives the caller its own answer', async () => {
    const w = createListWrites();
    let ok!: (v: string) => void;
    let bad!: (e: Error) => void;
    const a = w.track(new Promise<string>((r) => (ok = r)));
    const b = w.track(new Promise<string>((_, r) => (bad = r)));
    let over = false;
    const wait = w.settled().then(() => (over = true));
    ok('saved');
    expect(await a).toBe('saved');
    await new Promise((r) => setTimeout(r, 0));
    expect(over).toBe(false);
    bad(new Error('no signal'));
    await expect(b).rejects.toThrow('no signal');
    await wait;
    expect(over).toBe(true);
  });

  it('does not wait at all with nothing in flight, and gives up on a slow one', async () => {
    vi.useFakeTimers();
    const w = createListWrites(3000);
    await w.settled();
    void w.track(new Promise(() => undefined));
    let over = false;
    void w.settled().then(() => (over = true));
    await vi.advanceTimersByTimeAsync(2999);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(over).toBe(true);
  });
});
