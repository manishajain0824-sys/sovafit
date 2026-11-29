// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickParam, replaceParam, routerFollowsHistory, withParam } from './url-state';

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
  // Always called with .call(window.history).
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const native = window.history.replaceState;
  /** What Next's router does once it is listening: wraps replaceState (and so hears about every write). */
  const routerListens = () => {
    const heard: string[] = [];
    window.history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
      heard.push(String(url));
      return native.call(window.history, data, unused, url);
    };
    return heard;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    native.call(window.history, null, '', '/clients/c1');
    // jsdom's own is plain JavaScript; a bound copy reads as the browser's built-in one ("[native code]").
    window.history.replaceState = native.bind(window.history);
  });
  afterEach(() => {
    window.history.replaceState = native;
    vi.useRealTimers();
  });

  it('tells a wrapped replaceState from the browser’s own', () => {
    expect(routerFollowsHistory()).toBe(false);
    routerListens();
    expect(routerFollowsHistory()).toBe(true);
  });

  it('writes straight away once the router is listening', () => {
    const heard = routerListens();
    replaceParam('period', '3m', '4w');
    expect(window.location.search).toBe('?period=3m');
    expect(heard).toEqual(['/clients/c1?period=3m']);
  });

  it('right after a load, waits until the router is listening, so the screen follows the address', () => {
    replaceParam('period', '3m', '4w');
    expect(window.location.search).toBe('');
    vi.advanceTimersByTime(50);
    const heard = routerListens();
    vi.advanceTimersByTime(50);
    expect(window.location.search).toBe('?period=3m');
    expect(heard).toEqual(['/clients/c1?period=3m']);
  });

  it('drops a waiting write when the page was left meanwhile', () => {
    replaceParam('period', '3m', '4w');
    native.call(window.history, null, '', '/home');
    routerListens();
    vi.advanceTimersByTime(100);
    expect(window.location.pathname).toBe('/home');
    expect(window.location.search).toBe('');
  });

  it('writes anyway if the router never listens (no endless wait)', () => {
    replaceParam('period', '3m', '4w');
    vi.advanceTimersByTime(2_100);
    expect(window.location.search).toBe('?period=3m');
  });
});
