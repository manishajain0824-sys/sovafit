import { describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const focus = vi.hoisted(() => ({ effect: null as null | (() => void) }));
vi.mock('./use-focus-effect', () => ({ useFocusEffect: (fn: () => void) => (focus.effect = fn) }));

const { mount, unmount } = await import('./fake-hooks');
const { useOnReturn } = await import('./use-on-return');

describe('useOnReturn', () => {
  it('reads again each time the screen is back in view, not when it first opens', () => {
    const again = vi.fn();
    mount(() => useOnReturn(again));
    focus.effect?.();
    expect(again).not.toHaveBeenCalled();
    focus.effect?.();
    focus.effect?.();
    expect(again).toHaveBeenCalledTimes(2);
    unmount();
  });
});
