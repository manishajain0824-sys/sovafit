import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityCard } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives are plain tags, and each component's state is kept here
// in call order so a tap can be followed by a second render.
const slots: unknown[] = [];
let at = 0;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (first: unknown) => {
    const i = at++;
    if (!(i in slots)) slots[i] = first;
    return [slots[i], (next: unknown) => (slots[i] = typeof next === 'function' ? (next as (v: unknown) => unknown)(slots[i]) : next)];
  },
  useRef: (current: unknown) => ({ current }),
  useMemo: (make: () => unknown) => make(),
  useEffect: () => undefined,
}));
vi.mock('react-native', () => ({
  AccessibilityInfo: { setAccessibilityFocus: vi.fn() },
  AppState: {},
  Linking: {},
  Platform: { OS: 'ios', select: (o: { ios?: unknown }) => o.ios },
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
  Text: 'Text',
  View: 'View',
  findNodeHandle: () => null,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('../ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui/dark-viewer', () => import('../ui/dark-viewer'));
vi.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', useReduceMotion: () => false }));
vi.mock('@/components/ui/icons', () => ({ ChevronIcon: 'ChevronIcon' }));
vi.mock('@/components/photo/sharp-photo', () => ({ SharpPhoto: 'SharpPhoto' }));
vi.mock('@/components/log/summary-cards', () => ({ CompareCard: 'CompareCard', ExerciseList: 'ExerciseList', StatsStrip: 'StatsStrip', SummaryHeroCard: 'SummaryHeroCard' }));
vi.mock('@/components/stickers/sticker', () => ({ Sticker: 'Sticker' }));
vi.mock('../community/post-gallery', () => ({ PostGallery: 'PostGallery' }));
vi.mock('@/lib/community-api', () => ({ signedUrls: vi.fn() }));
vi.mock('@/lib/signed-url-cache', () => ({}));
vi.mock('@/lib/use-new-stickers', () => ({ useCommunityRecipes: () => false }));
vi.mock('../community/recipe-feed-card', () => ({ RecipeFeedCard: 'RecipeFeedCard' }));
vi.mock('@/lib/community-share', () => ({ cardLinesShown: () => [] }));
vi.mock('@/lib/post-gallery', () => ({}));
vi.mock('@/lib/photo-carousel', () => import('../../lib/photo-carousel'));
vi.mock('@/lib/sticker-card-logic', () => import('../../lib/sticker-card-logic'));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'font' }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, radius: {}, space: {}, stickerCardColors: {} }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), space: {}, radius: {} }) }));
vi.mock('./sticker-card', () => ({ Badge: 'Badge', InfoIcon: 'InfoIcon', RimmedArt: 'RimmedArt', Sparks: 'Sparks' }));
vi.mock('@/components/stickers/feed-sticker-card', () => import('./feed-sticker-card'));
vi.mock('@/components/stickers/sticker-viewer', () => import('./sticker-viewer'));

const { CardView } = await import('../community/parts');

type P = Record<string, unknown> & { testID?: string; children?: unknown };
type El = { type: unknown; props: P; ref?: unknown };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const { type, props } = n as El;
    if (typeof type === 'function') return walk((type as (p: P) => unknown)(props), out);
    if (type && typeof type === 'object' && 'render' in type) return walk((type as { render: (p: P, r: unknown) => unknown }).render(props, null), out);
    out.push(n as El);
    walk(props.children, out);
  }
  return out;
};

const card = { kind: 'sticker', stickerKey: 'bull', shiny: false, count: 1, volumeKg: 8541, setCount: 20 } as unknown as CommunityCard;
const render = (props: { enlarge?: boolean } = {}) => {
  at = 0;
  const els = walk(CardView({ card, units: 'lb', authorName: 'Dana', ...props }));
  const id = (t: string) => els.find((e) => e.props.testID === t);
  return { els, id, press: (t: string) => (id(t)!.props.onPress as () => void)(), viewer: els.find((e) => e.type === 'Modal' && walk(e.props.children).some((c) => c.props.testID === 'sticker-viewer'))! };
};

describe('tap a sticker to see it bigger', () => {
  beforeEach(() => void (slots.length = 0));

  it('opens on a tap on the sticker, and only then', () => {
    expect(render().viewer.props.visible).toBe(false);
    render().press('feed-sticker-card-enlarge');
    const { id, viewer } = render();
    expect(viewer.props.visible).toBe(true);
    expect(id('sticker-viewer-name')).toBeDefined();
  });

  const ways: [string, (r: ReturnType<typeof render>) => void][] = [
    ['the x', (r) => r.press('sticker-viewer-close')],
    ['a tap anywhere else', (r) => r.press('sticker-viewer-scrim')],
    ['Android back', (r) => (r.viewer.props.onRequestClose as () => void)()],
    ["VoiceOver's escape", (r) => (r.id('sticker-viewer')!.props.onAccessibilityEscape as () => void)()],
  ];
  it.each(ways)('closes with %s', (_name, close) => {
    render().press('feed-sticker-card-enlarge');
    const open = render();
    expect(open.viewer.props.visible).toBe(true);
    close(open);
    expect(render().viewer.props.visible).toBe(false);
  });

  it('is a button that waits for the finger to rest, so a swipe in the gallery does not open it', () => {
    const button = render().id('feed-sticker-card-enlarge')!;
    expect(button.type).toBe('Pressable');
    expect(button.props).toMatchObject({ unstable_pressDelay: 150, accessibilityRole: 'button' });
    expect(button.props.accessibilityLabel).toMatch(/Opens the sticker full size\.$/);
  });

  it('has nothing to tap in the new-post preview: a plain picture, not a dimmed button', () => {
    const { els, id, viewer } = render({ enlarge: false });
    expect(id('feed-sticker-card-enlarge')).toBeUndefined();
    expect(viewer.props.visible).toBe(false);
    const picture = els.find((e) => e.props.accessibilityRole === 'image')!;
    expect(picture.type).toBe('View');
    expect(picture.props).toMatchObject({ accessible: true });
    expect(picture.props.accessibilityLabel).not.toMatch(/full size/);
    expect(els.filter((e) => e.props.disabled)).toEqual([]);
  });

  it('is off in the new-post screen', () => {
    const screen = readFileSync(new URL('../../app/(app)/community/new.tsx', import.meta.url), 'utf8');
    expect(screen.match(/<CardView [^>]*>/g)).toEqual([expect.stringContaining('enlarge={false}')]);
  });
});
