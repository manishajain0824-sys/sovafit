// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTouchDevice } from './touch-device';

function setup(o: { coarse?: boolean; ua?: string; platform?: string; touchPoints?: number }) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && !!o.coarse }));
  vi.stubGlobal('navigator', {
    userAgent: o.ua ?? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    platform: o.platform ?? 'MacIntel',
    maxTouchPoints: o.touchPoints ?? 0,
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isTouchDevice', () => {
  it('a phone (coarse pointer) is touch', () => {
    setup({ coarse: true });
    expect(isTouchDevice()).toBe(true);
  });
  it('an iPad with a keyboard and trackpad (fine pointer, reports as a Mac) is touch', () => {
    setup({ coarse: false, platform: 'MacIntel', touchPoints: 5 });
    expect(isTouchDevice()).toBe(true);
  });
  it('an iPhone user agent is touch', () => {
    setup({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' });
    expect(isTouchDevice()).toBe(true);
  });
  it('a Mac or PC with a mouse is not', () => {
    setup({});
    expect(isTouchDevice()).toBe(false);
    setup({ platform: 'Win32', ua: 'Mozilla/5.0 (Windows NT 10.0)', touchPoints: 10 });
    expect(isTouchDevice()).toBe(false);
  });
});
