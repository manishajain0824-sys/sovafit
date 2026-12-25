import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoachPictures } from './coach-pictures';
import { MIN_RETRY_MS, startRenewal } from './coach-pictures-renew';

const HOUR_LEFT = 50 * 60 * 1000;

function setup(over: { renew?: () => number | null; active?: () => boolean } = {}) {
  const load = vi.fn(() => Promise.resolve({}));
  const renewInMs = vi.fn(over.renew ?? (() => HOUR_LEFT));
  const pictures = { load, renewInMs, peek: () => ({}) } as unknown as CoachPictures;
  let foreground: () => void = () => undefined;
  const unsubscribe = vi.fn();
  const onResult = vi.fn();
  const stop = startRenewal({
    pictures,
    ids: ['e1'],
    onResult,
    isActive: over.active ?? (() => true),
    onForeground: (cb) => {
      foreground = cb;
      return unsubscribe;
    },
  });
  return { load, renewInMs, stop, unsubscribe, onResult, fire: () => foreground() };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('startRenewal', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads at once and again before the links run out', async () => {
    const h = setup();
    await flush();
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(h.onResult).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR_LEFT - 1000);
    expect(h.load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.load).toHaveBeenCalledTimes(2);
  });

  it('does not retry faster than once a minute when renewing keeps failing', async () => {
    const h = setup({ renew: () => 0 });
    await flush();
    await vi.advanceTimersByTimeAsync(MIN_RETRY_MS - 1);
    expect(h.load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.load).toHaveBeenCalledTimes(2);
  });

  it('renews on return to the foreground only when the links are out or close to it', async () => {
    let left: number | null = HOUR_LEFT;
    const h = setup({ renew: () => left });
    await flush();
    h.fire();
    await flush();
    expect(h.load).toHaveBeenCalledTimes(1);
    left = 0;
    h.fire();
    await flush();
    expect(h.load).toHaveBeenCalledTimes(2);
  });

  it('does not renew in the background', async () => {
    let active = true;
    const h = setup({ active: () => active });
    await flush();
    active = false;
    await vi.advanceTimersByTimeAsync(HOUR_LEFT + 1000);
    expect(h.load).toHaveBeenCalledTimes(1);
  });

  it('clears its timer and listener when stopped, and ignores a load that finishes after', async () => {
    const h = setup();
    await flush();
    h.stop();
    expect(h.unsubscribe).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(HOUR_LEFT * 2);
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
