import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// A sent message must be on screen, also when the reader had scrolled up. Incoming messages never move the list.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
vi.mock('react-native', () => ({
  Animated: {},
  Easing: {},
  BackHandler: {},
  Keyboard: {},
  View: () => null,
  StyleSheet: { create: (s: unknown) => s },
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock('expo-haptics', () => ({}));
vi.mock('@/lib/hold-layout', () => ({ heldBubbleMaxHeight: () => 0, heldScrollBy: () => 0 }));
vi.mock('@/theme/theme', () => ({ palette: { scrim: '' } }));
vi.mock('@/lib/hold-motion-logic', () => ({ HOLD_MS: 200 }));
vi.mock('../components/messages/hold-motion', () => ({ HoldMotion: {}, createListMotion: () => ({}), holdProgress: { setValue: () => undefined }, useCellMotion: () => ({}) }));

const { mount, unmount } = await import('./fake-hooks');
const { useHoldList } = await import('../components/messages/hold-list');

describe('the chat list after my own send', () => {
  it('goes to the newest message (offset 0: the list is upside down)', () => {
    const view = mount(() => useHoldList(null, () => undefined, { actions: 0, tray: false }));
    const hold = view.result() as ReturnType<typeof useHoldList>;
    const scrollToOffset = vi.fn();
    (hold.list.ref as { current: unknown }).current = { scrollToOffset };
    hold.toNewest();
    expect(scrollToOffset).toHaveBeenCalledExactlyOnceWith({ offset: 0, animated: true });
    unmount();
  });

  it.each(['../app/(app)/coach/chat.tsx', '../app/(app)/messages/group/[groupId].tsx'])('%s: only sending does it, text or photo', (path) => {
    const src = readFileSync(new URL(path, import.meta.url), 'utf8');
    // The write box has one onSend for words and photos.
    expect(src).toMatch(/onSend=\{\(draft\) => \{[^}]*\}\);\s*replies\.clear\(\);\s*hold\.toNewest\(\);\s*\}\}/);
    expect(src.match(/toNewest/g)).toHaveLength(1);
  });
});
