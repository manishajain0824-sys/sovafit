import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoachPictures, type CoachPictureRow, type CoachPictures } from './coach-pictures';
import { memoryStorage } from './log-fixtures';
import { MIN_RETRY_MS, startRenewal } from './coach-pictures-renew';

const HOUR_LEFT = 50 * 60 * 1000;

function setup(over: { renew?: () => number | null; active?: () => boolean } = {}) {
  const load = vi.fn(() => Promise.resolve({}));
  const loadWithStatus = vi.fn(() => Promise.resolve({ pictures: {}, ok: true }));
  const renewInMs = vi.fn(over.renew ?? (() => HOUR_LEFT));
  const pictures = { load, loadWithStatus, renewInMs, peek: () => ({}) } as unknown as CoachPictures;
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
  return { load: loadWithStatus, renewInMs, stop, unsubscribe, onResult, fire: () => foreground() };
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

  const real = (over: { fetchRows?: () => Promise<CoachPictureRow[]>; signPaths?: (p: string[]) => Promise<Map<string, string>> } = {}) => {
    const fetchRows = vi.fn(over.fetchRows ?? (() => Promise.resolve([])));
    const signPaths = vi.fn(over.signPaths ?? ((p: string[]) => Promise.resolve(new Map(p.map((x) => [x, `u/${x}`] as const)))));
    const pictures = createCoachPictures({ storage: memoryStorage(), userId: 'u', workspaceId: 'w', fetchRows, signPaths });
    let foreground: () => void = () => undefined;
    startRenewal({ pictures, ids: ['e1'], onResult: () => undefined, isActive: () => true, onForeground: (cb) => ((foreground = cb), () => undefined) });
    return { fetchRows, fire: () => foreground() };
  };

  it('asks the server once when the coach has no pictures: no timer, no reload on foreground', async () => {
    const h = real();
    await flush();
    expect(h.fetchRows).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000);
    h.fire();
    await flush();
    expect(h.fetchRows).toHaveBeenCalledTimes(1);
  });

  it('retries a failed read with a growing wait: 1, 2, 4, 8, then 15 minutes at most', async () => {
    const h = real({ fetchRows: () => Promise.reject(new Error('offline')) });
    await flush();
    const min = 60 * 1000;
    let calls = 1;
    for (const wait of [1, 2, 4, 8, 15, 15]) {
      await vi.advanceTimersByTimeAsync(wait * min - 1);
      expect(h.fetchRows).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      calls += 1;
      expect(h.fetchRows).toHaveBeenCalledTimes(calls);
    }
  });

  it('retries on foreground after a failure', async () => {
    const h = real({ fetchRows: () => Promise.reject(new Error('offline')) });
    await flush();
    h.fire();
    await flush();
    expect(h.fetchRows).toHaveBeenCalledTimes(2);
  });

  it('runs one load at a time: a timer and a foreground event together leave no timer after stop', async () => {
    let release: () => void = () => undefined;
    const loads = vi.fn(() => new Promise<{ pictures: Record<string, never[]>; ok: boolean }>((res) => {
      release = () => res({ pictures: {}, ok: true });
    }));
    let left = HOUR_LEFT;
    const pictures = { loadWithStatus: loads, renewInMs: () => left, peek: () => ({}) } as unknown as CoachPictures;
    let foreground: () => void = () => undefined;
    const stop = startRenewal({ pictures, ids: ['e1'], onResult: () => undefined, isActive: () => true, onForeground: (cb) => ((foreground = cb), () => undefined) });
    release();
    await flush();
    await vi.advanceTimersByTimeAsync(HOUR_LEFT); // the timer starts a run (pending)
    left = 0; // the links are out, so the foreground event would start a run of its own
    foreground(); // the phone woke: the foreground event fires while that run is still going
    expect(loads).toHaveBeenCalledTimes(2); // not 3
    release();
    await flush();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(HOUR_LEFT * 3);
    expect(loads).toHaveBeenCalledTimes(2);
  });
});
