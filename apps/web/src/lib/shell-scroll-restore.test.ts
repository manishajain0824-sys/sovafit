// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { restoreTo } from './shell-scroll-restore';

afterEach(() => vi.useRealTimers());

describe('restoreTo', () => {
  it('waits until the page is tall enough, then scrolls there once', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'Date'] });
    let height = 600;
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => height });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    restoreTo(450);
    await vi.advanceTimersByTimeAsync(200);
    expect(scrollTo).not.toHaveBeenCalled();
    height = 1200;
    await vi.advanceTimersByTimeAsync(50);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 450);
  });

  it('gives up when the coach scrolls themselves', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'Date'] });
    let height = 600;
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => height });
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    restoreTo(900);
    window.dispatchEvent(new Event('wheel'));
    height = 3000;
    await vi.advanceTimersByTimeAsync(200);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
