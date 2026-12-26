import { beforeEach, describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): its one state is kept here, and an effect runs at once.
const state = vi.hoisted((): { shown?: unknown } => ({}));
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (first: unknown) => [(state.shown ??= first), (to: unknown) => void (state.shown = to)],
  useEffect: (run: () => void) => run(),
}));

vi.mock('./app-modal', () => ({ Modal: 'Modal' }));
vi.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
vi.mock('react-native', () => ({ Image: 'Image', Pressable: 'Pressable', StyleSheet: { create: (s: unknown) => s } }));
vi.mock('@/components/ui/dark-viewer', () => import('./dark-viewer'));
vi.mock('@/components/ui/menu-sheet', () => ({ MenuSheet: 'MenuSheet' }));
vi.mock('@/theme/theme', () => ({ palette: { onBrand: 'dark' } }));

const { DarkViewer } = await import('./dark-viewer');
const { PhotoViewer } = await import('../community/sheets');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const clock = (modal: El) => (modal.props.children as (El | null)[]).find((c) => c?.type === 'StatusBar')?.props.style;
const open = (props: { visible?: boolean; fade?: boolean } = {}) => DarkViewer({ visible: true, onClose: () => {}, ground: 'dark', children: null, ...props }) as unknown as El;

describe('the dark full-screen viewer', () => {
  beforeEach(() => void (state.shown = undefined));
  const onShow = (modal: El) => (modal.props.onShow as () => void)();

  it('turns the clock light only once it is open, each time, and gives it back on closing', () => {
    for (let time = 0; time < 2; time += 1) {
      const opening = open();
      expect(clock(opening)).toBeUndefined();
      onShow(opening);
      expect(clock(open())).toBe('light');
      expect(clock(open({ visible: false }))).toBeUndefined();
    }
  });

  it('a late "open" after closing does not count for the next time', () => {
    onShow(open({ visible: false }));
    expect(clock(open())).toBeUndefined();
  });

  it('is a real full-screen pop-up: iPhone ignores the clock colour of a transparent one', () => {
    const { props } = open();
    expect(props).toMatchObject({ presentationStyle: 'fullScreen', backdropColor: 'dark', animationType: 'fade' });
    expect(props.transparent).toBeUndefined();
    expect(open({ fade: false }).props.animationType).toBe('none');
  });

  it('is what a photo opens in (posts and group chat)', () => {
    const onClose = vi.fn();
    const viewer = PhotoViewer({ url: 'photo', onClose }) as unknown as El;
    expect(viewer.type).toBe(DarkViewer);
    expect(viewer.props).toMatchObject({ visible: true, onClose, ground: 'dark' });
    expect((PhotoViewer({ url: null, onClose }) as unknown as El).props.visible).toBe(false);
  });
});
