// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The app loads lib/history-layers with its first script, so it wraps history.replaceState before Next's router does.
import { resetHistoryLayersForTests } from './history-layers';
import { pickParam, replaceParam, withParam } from './url-state';

describe('pickParam', () => {
  const allowed = ['active', 'missed', 'invited'] as const;
  it('reads an allowed value from the address', () => {
    expect(pickParam('missed', allowed, 'active')).toBe('missed');
  });
  it('falls back when the value is missing or not one of the choices (an old or hand-edited link)', () => {
    expect(pickParam(null, allowed, 'active')).toBe('active');
    expect(pickParam('', allowed, 'active')).toBe('active');
    expect(pickParam('everyone', allowed, 'active')).toBe('active');
  });
});

describe('withParam', () => {
  it('sets the value and keeps the rest of the address', () => {
    expect(withParam('https://x.test/clients?q=ann#top', 'filter', 'missed', 'active')).toBe('/clients?q=ann&filter=missed#top');
  });
  it('leaves the default out, so a plain page keeps a plain address', () => {
    expect(withParam('https://x.test/clients?filter=missed&q=ann', 'filter', 'active', 'active')).toBe('/clients?q=ann');
    expect(withParam('https://x.test/clients?filter=missed', 'filter', 'active', 'active')).toBe('/clients');
  });
  it('replaces a value already there', () => {
    expect(withParam('https://x.test/home?chip=missed', 'chip', 'scans', 'all')).toBe('/home?chip=scans');
  });
});

describe('replaceParam', () => {
  // history-layers' wrapper (installed on import): the one Next's router wraps once it is listening.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const underRouter = window.history.replaceState;
  /** What Next's router does once it is listening: wraps replaceState, copies its own state in, hears the address. */
  const routerListens = () => {
    const heard: string[] = [];
    window.history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
      const own = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      if (own && !own.__NA) {
        own.__NA = true;
        heard.push(String(url));
      }
      return underRouter.call(window.history, data, unused, url);
    };
    return heard;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState = underRouter;
    underRouter.call(window.history, null, '', '/clients/c1');
    resetHistoryLayersForTests();
  });
  afterEach(() => {
    window.history.replaceState = underRouter;
    vi.useRealTimers();
  });

  it('history-layers is loaded first and wraps replaceState (so "is it still the browser’s own" says nothing)', () => {
    expect(Function.prototype.toString.call(underRouter)).not.toContain('[native code]');
  });

  it('once the router is listening, writes once and the router hears it', () => {
    const heard = routerListens();
    replaceParam('period', '3m', '4w');
    expect(window.location.search).toBe('?period=3m');
    expect(heard).toEqual(['/clients/c1?period=3m']);
    vi.advanceTimersByTime(100);
    expect(heard).toHaveLength(1);
  });

  it('right after a load (only history-layers wraps it), says it again until the router hears it', () => {
    replaceParam('period', '3m', '4w');
    // The address changes straight away; the router isn't listening yet.
    expect(window.location.search).toBe('?period=3m');
    vi.advanceTimersByTime(50);
    const heard = routerListens();
    vi.advanceTimersByTime(50);
    expect(heard).toEqual(['/clients/c1?period=3m']);
    vi.advanceTimersByTime(100);
    expect(heard).toHaveLength(1);
  });

  it('a newer choice stops an older one still waiting for the router', () => {
    replaceParam('period', '3m', '4w');
    replaceParam('period', '1y', '4w');
    const heard = routerListens();
    vi.advanceTimersByTime(100);
    expect(heard).toEqual(['/clients/c1?period=1y']);
    expect(window.location.search).toBe('?period=1y');
  });

  it('stops when the page was left meanwhile', () => {
    replaceParam('period', '3m', '4w');
    underRouter.call(window.history, null, '', '/home');
    const heard = routerListens();
    vi.advanceTimersByTime(100);
    expect(heard).toEqual([]);
    expect(window.location.pathname).toBe('/home');
    expect(window.location.search).toBe('');
  });

  it('stops repeating as soon as the browser refuses a write (Safari: too many history calls)', () => {
    replaceParam('period', '3m', '4w');
    const refused = vi.fn(() => {
      throw new DOMException('Attempt to use history.replaceState() more than 100 times per 30 seconds', 'SecurityError');
    });
    window.history.replaceState = refused;
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(refused).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('a refused first write does not throw at the caller', () => {
    window.history.replaceState = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    expect(() => replaceParam('period', '3m', '4w')).not.toThrow();
  });

  it('repeats at most every 50 ms (no more than 40 writes in the 2 s)', () => {
    const spy = vi.spyOn(window.history, 'replaceState');
    replaceParam('period', '3m', '4w');
    vi.advanceTimersByTime(3_000);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(41);
  });

  it('gives up after 2 s if the router never listens (no endless repeats)', () => {
    const spy = vi.spyOn(window.history, 'replaceState');
    replaceParam('period', '3m', '4w');
    vi.advanceTimersByTime(3_000);
    const calls = spy.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    vi.advanceTimersByTime(3_000);
    expect(spy.mock.calls.length).toBe(calls);
    expect(window.location.search).toBe('?period=3m');
  });
});
