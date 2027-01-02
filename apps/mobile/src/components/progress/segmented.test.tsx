import { describe, expect, it, vi } from 'vitest';

// Segmented is called as a function (no renderer): React Native's primitives are plain tags here.
const env = vi.hoisted(() => ({ large: false }));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s },
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  ActivityIndicator: 'ActivityIndicator',
  Platform: { OS: 'ios' },
  useWindowDimensions: () => ({ fontScale: 1 }),
}));
vi.mock('@/lib/android-layout', () => import('../../lib/android-layout'));
vi.mock('expo-router', () => ({ useRouter: () => ({}) }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', ErrorText: 'ErrorText', OfflineTitle: 'OfflineTitle' }));
vi.mock('@/components/ui/icons', () => ({ ChevronIcon: 'ChevronIcon' }));
vi.mock('@/components/ui/painter-style', () => ({ segmentStyle: () => ({ box: {}, text: { color: 'ink' } }), segmentTrackStyle: () => ({}) }));
vi.mock('@/lib/body-api', () => ({ PROGRESS_LOAD_FAILED: '' }));
vi.mock('@/lib/large-text', () => ({ stackedFill: () => null, titleFit: () => ({}) }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => env.large }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, white: 'white', TITLE_MAX_SCALE: 1.3, segmentOnFill: 'fill', segmentOnText: 'on' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ text: () => ({}), radius: {}, space: {}, lift: () => null, scheme: 'light' }) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'font' }));

const { Segmented } = await import('./parts');

type El = { type: unknown; props: Record<string, unknown> };
function all(node: unknown): El[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (typeof node !== 'object' || node === null || !('props' in node)) return [];
  const el = node as El;
  return [el, ...all(el.props.children)];
}

const icon = () => ({ type: 'TheIcon', props: {} }) as never;
const icons = () =>
  all(Segmented({ options: [{ key: 'a', label: 'From coach', icon }], value: 'a', onChange: () => undefined, label: 'Recipes', testIDPrefix: 't', kit: true })).filter(
    (e) => e.type === 'TheIcon',
  ).length;

describe('Segmented with icons', () => {
  it('draws the icon beside its label at normal text sizes', () => {
    env.large = false;
    expect(icons()).toBe(1);
  });

  it('leaves the icon out at the largest text sizes, where it would sit on top of the words', () => {
    env.large = true;
    expect(icons()).toBe(0);
  });
});
