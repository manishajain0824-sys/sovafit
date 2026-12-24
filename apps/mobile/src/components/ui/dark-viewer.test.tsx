import { describe, expect, it, vi } from 'vitest';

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
  it('has a light clock only while it is open', () => {
    expect(clock(open())).toBe('light');
    expect(clock(open({ visible: false }))).toBeUndefined();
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
