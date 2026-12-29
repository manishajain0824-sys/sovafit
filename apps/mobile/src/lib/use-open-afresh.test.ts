// 28 Dec 2026: after "Check again" > "Join", Today stayed on its spinner until another tab was opened. expo-router
// (since 58.1.0, github.com/expo/expo/issues/55445) sends its only "in view" signal before Today listens, while its own
// state still names the closed "Ask your coach" screen. On the phone that state was right about 150 ms later.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const router = vi.hoisted(() => ({ drawn: true, stored: true }));
vi.mock('expo-router', () => {
  const navigation = { isFocused: () => router.stored };
  return { useIsFocused: () => router.drawn, useNavigation: () => navigation };
});

import { mount, unmount } from './fake-hooks';
import { useOpenAfresh } from './use-open-afresh';

beforeEach(() => {
  vi.useFakeTimers();
  router.drawn = true;
  router.stored = true;
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('useOpenAfresh', () => {
  it('opens the screen afresh, once, when the router catches up with what it shows', () => {
    router.stored = false;
    const s = mount(() => useOpenAfresh());
    vi.advanceTimersByTime(150);
    expect(s.result()).toBe(0);
    router.stored = true;
    vi.advanceTimersByTime(50);
    expect(s.result()).toBe(1);
    s.rerender();
    vi.advanceTimersByTime(5000);
    expect(s.result()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves a screen that opened the normal way alone, also after leaving and coming back', () => {
    const s = mount(() => useOpenAfresh());
    expect(vi.getTimerCount()).toBe(0);
    router.drawn = router.stored = false;
    s.rerender();
    router.drawn = true;
    s.rerender();
    router.stored = true;
    vi.advanceTimersByTime(5000);
    expect(s.result()).toBe(0);
  });

  it('leaves a screen that opened behind another one alone when it comes into view', () => {
    router.drawn = router.stored = false;
    const s = mount(() => useOpenAfresh());
    router.drawn = true;
    s.rerender();
    router.stored = true;
    s.rerender();
    vi.advanceTimersByTime(5000);
    expect(s.result()).toBe(0);
  });

  it('stops waiting when the person goes to another screen first: coming back sends the signal', () => {
    router.stored = false;
    const s = mount(() => useOpenAfresh());
    router.drawn = false;
    s.rerender();
    expect(vi.getTimerCount()).toBe(0);
    router.drawn = router.stored = true;
    s.rerender();
    vi.advanceTimersByTime(5000);
    expect(s.result()).toBe(0);
  });

  it('stops waiting when the screen closes', () => {
    router.stored = false;
    mount(() => useOpenAfresh());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Today, the only screen a guard opens that waits for the signal, uses it', () => {
    const today = readFileSync(join(__dirname, '../app/(app)/(tabs)/today.tsx'), 'utf8');
    expect(today).toMatch(/export default function Today\(\) \{\s*return <TodayScreen key=\{useOpenAfresh\(\)\} \/>;\s*\}/);
  });
});
