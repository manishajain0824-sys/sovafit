import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real hook, rendered with the fake hook runtime: one guard per screen that survives re-renders.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const push = vi.fn();
vi.mock('expo-router', () => ({ useRouter: () => ({ push }) }));

const { mount, unmount } = await import('./fake-hooks');
const { usePushOnce } = await import('./use-push-once');
const { PUSH_ONCE_MS } = await import('./tap-guard');

let now = 10_000;
beforeEach(() => {
  push.mockClear();
  now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

describe('usePushOnce (audit D6)', () => {
  it('a double tap opens one screen', () => {
    const view = mount(() => usePushOnce());
    const go = view.result() as (href: string) => void;
    go('/plan/1');
    now += 80;
    go('/plan/1');
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/plan/1');
  });

  it('keeps its guard across re-renders, so a tap on another row right after is dropped too', () => {
    const view = mount(() => usePushOnce());
    (view.result() as (href: string) => void)('/plan/1');
    view.rerender();
    now += 100;
    (view.result() as (href: string) => void)('/plan/2');
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('opens again once the half second has passed', () => {
    const view = mount(() => usePushOnce());
    const go = view.result() as (href: string) => void;
    go('/plan/1');
    now += PUSH_ONCE_MS;
    go('/plan/2');
    expect(push.mock.calls).toEqual([['/plan/1'], ['/plan/2']]);
  });
});
