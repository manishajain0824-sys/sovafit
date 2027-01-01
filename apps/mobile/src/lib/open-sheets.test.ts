import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GONE_MS, createOpenSheets } from './open-sheets';

describe('createOpenSheets', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('puts aside only the sheets open now, and brings them back', () => {
    const s = createOpenSheets();
    const [first, closed, later] = [vi.fn(), vi.fn(), vi.fn()];
    s.open(first);
    s.open(closed)();
    void s.putAside();
    s.open(later);
    expect(first).toHaveBeenLastCalledWith(expect.any(Function));
    expect(closed).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
    s.bringBack();
    expect(first).toHaveBeenLastCalledWith(null);
  });

  /** Whether putAside is done yet. */
  const watch = (p: Promise<void>) => {
    const w = { done: false };
    void p.then(() => (w.done = true));
    return w;
  };
  const tick = () => vi.advanceTimersByTimeAsync(0);

  it('is done only when every sheet has left the screen', async () => {
    const s = createOpenSheets();
    const gone: (() => void)[] = [];
    s.open((g) => g && gone.push(g));
    s.open((g) => g && gone.push(g));
    const w = watch(s.putAside());
    gone[0]?.();
    await tick();
    expect(w.done).toBe(false);
    gone[1]?.();
    await tick();
    expect(w.done).toBe(true);
  });

  it('is done at once with nothing open, and when the sheet closes while it is leaving', async () => {
    const s = createOpenSheets();
    const none = watch(s.putAside());
    await tick();
    expect(none.done).toBe(true);
    const close = s.open(vi.fn());
    const w = watch(s.putAside());
    await tick();
    expect(w.done).toBe(false);
    close();
    await tick();
    expect(w.done).toBe(true);
  });

  it('never waits longer than the limit for a sheet that says nothing', async () => {
    const s = createOpenSheets();
    s.open(vi.fn());
    const w = watch(s.putAside());
    await vi.advanceTimersByTimeAsync(GONE_MS - 1);
    expect(w.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.done).toBe(true);
  });

  it('says when one opens, until nobody listens', () => {
    const s = createOpenSheets();
    const heard = vi.fn();
    const stop = s.onOpened(heard);
    s.open(vi.fn());
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    s.open(vi.fn());
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('is anything over the screen', () => {
  it('is yes while a sheet or a page above the sheets is up, without telling the sheet listeners about the page', () => {
    const sheets = createOpenSheets();
    const heard = vi.fn();
    sheets.onOpened(heard);
    expect(sheets.any()).toBe(false);
    const close = sheets.open(() => undefined);
    expect(sheets.any()).toBe(true);
    close();
    expect(sheets.any()).toBe(false);
    const uncover = sheets.cover();
    expect(sheets.any()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    uncover();
    expect(sheets.any()).toBe(false);
  });
});
