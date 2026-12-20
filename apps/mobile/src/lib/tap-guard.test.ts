import { describe, expect, it } from 'vitest';
import { PUSH_ONCE_MS, createTapGuard } from './tap-guard';

describe('tap guard (audit D6: a double tap opens one screen, not two)', () => {
  it('lets the first tap through and drops repeats inside the window', () => {
    let now = 1000;
    const allow = createTapGuard(PUSH_ONCE_MS, () => now);
    expect(allow()).toBe(true);
    now += 120;
    expect(allow()).toBe(false);
    now += PUSH_ONCE_MS - 121;
    expect(allow()).toBe(false);
  });
  it('lets a tap through again once the window has passed since the last allowed tap', () => {
    let now = 0;
    const allow = createTapGuard(PUSH_ONCE_MS, () => now);
    expect(allow()).toBe(true);
    now = PUSH_ONCE_MS;
    expect(allow()).toBe(true);
    now += 10;
    expect(allow()).toBe(false);
  });
  it('the window is about half a second', () => {
    expect(PUSH_ONCE_MS).toBe(500);
  });
  it('each guard keeps its own clock', () => {
    const now = 0;
    const a = createTapGuard(PUSH_ONCE_MS, () => now);
    const b = createTapGuard(PUSH_ONCE_MS, () => now);
    expect(a()).toBe(true);
    expect(b()).toBe(true);
  });
});
