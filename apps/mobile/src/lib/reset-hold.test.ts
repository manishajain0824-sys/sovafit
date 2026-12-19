import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAuthEvent, HOLD_IDLE_LIMIT_MS, holdSessionForReset, onResetReleased, reReadSession, resetHeld } from './reset-hold';

afterEach(() => vi.useRealTimers());

describe('reset hold', () => {
  it('holds until the hold is ended, then tells the session provider once', async () => {
    const seen = vi.fn();
    const off = onResetReleased(seen);
    expect(resetHeld()).toBe(false);
    const { end } = holdSessionForReset();
    expect(resetHeld()).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    await end();
    await end(); // ending twice does nothing
    expect(resetHeld()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it('stays held until the last of two holds ends', async () => {
    const seen = vi.fn();
    const off = onResetReleased(seen);
    const a = holdSessionForReset().end;
    const b = holdSessionForReset().end;
    await a();
    expect(resetHeld()).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    await b();
    expect(resetHeld()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it('stops telling a provider that unsubscribed', async () => {
    const seen = vi.fn();
    onResetReleased(seen)();
    await holdSessionForReset().end();
    expect(seen).not.toHaveBeenCalled();
  });

  it('ending resolves only after the provider has re-read', async () => {
    let done = false;
    const off = onResetReleased(async () => {
      await new Promise((r) => setTimeout(r, 5));
      done = true;
    });
    await holdSessionForReset().end();
    expect(done).toBe(true);
    off();
  });

  it('a slow save (four 20 s requests) keeps the hold; it only times out once idle', async () => {
    vi.useFakeTimers();
    const hold = holdSessionForReset(); // busy from the start: no timer
    await vi.advanceTimersByTimeAsync(4 * 20_000);
    expect(resetHeld()).toBe(true);
    hold.busy(false); // saved, waiting on "Password set"
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_LIMIT_MS - 1);
    expect(resetHeld()).toBe(true);
    await vi.advanceTimersByTimeAsync(2);
    expect(resetHeld()).toBe(false);
  });

  it('a new save pauses the idle timer again', async () => {
    vi.useFakeTimers();
    const hold = holdSessionForReset();
    hold.busy(false);
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_LIMIT_MS - 10);
    hold.busy(true);
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_LIMIT_MS * 2);
    expect(resetHeld()).toBe(true);
    await hold.end();
    expect(resetHeld()).toBe(false);
  });
});

describe('session listener decisions', () => {
  type S = { id: string };
  const link: S = { id: 'link-session' };

  it('a SIGNED_IN while held is ignored', async () => {
    const apply = vi.fn();
    const { end } = holdSessionForReset();
    expect(applyAuthEvent<S>(link, apply)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    await end();
  });

  it('with no hold the event is applied', () => {
    const apply = vi.fn();
    expect(applyAuthEvent<S>(link, apply)).toBe(true);
    expect(apply).toHaveBeenCalledWith(link);
  });

  it('releasing after success applies the session the phone now has', async () => {
    const apply = vi.fn();
    const off = onResetReleased(() => reReadSession<S>(() => Promise.resolve({ data: { session: link } }), apply));
    await holdSessionForReset().end();
    expect(apply).toHaveBeenCalledWith(link);
    off();
  });

  it('releasing after a failed reset leaves the phone signed out (null)', async () => {
    const apply = vi.fn();
    const off = onResetReleased(() => reReadSession<S>(() => Promise.resolve({ data: { session: null } }), apply));
    const { end } = holdSessionForReset();
    applyAuthEvent<S>(link, apply); // the link's sign-in arrives while held and is ignored
    await end();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenLastCalledWith(null);
    off();
  });

  it('a failed re-read changes nothing and does not throw', async () => {
    const apply = vi.fn();
    await expect(reReadSession<S>(() => Promise.reject(new Error('offline')), apply)).resolves.toBeUndefined();
    expect(apply).not.toHaveBeenCalled();
  });
});
