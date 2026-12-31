// The calorie card waits for the right day (MJ 24 Dec, pic-2): grey shapes until that day's food is read, never zeros.
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => false }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/theme', () => ({ featureFill: 'f', macroColor: { protein: 'p', carbs: 'c', fat: 'f' }, onFeature: 'o', onFeature2: 'o2', palette: { primary: 'p', fill: 'f' }, trackOnFeature: 't' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ restyled: false, lift: () => ({}), scheme: 'dark' }) }));
vi.mock('@/components/ui/hero', () => ({ Hero: 'Hero' }));
vi.mock('@/components/ui/painter-food', () => ({ kcalCardLight: () => null }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: 'Skeleton' }));
vi.mock('./food-type', () => ({ font: () => ({}) }));

const { KcalCard } = await import('./kcal-card');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const bars = (['protein', 'carbs', 'fat'] as const).map((key) => ({ key, eaten: 0, target: 100, fraction: 0 }));
const card = { hasTargets: true, bars } as never;
const ids = (all: El[]) => all.map((e) => e.props.testID);

describe('KcalCard loading', () => {
  it('shows grey shapes and no numbers, bars or "kcal left" while that day is read', () => {
    const all = walk(KcalCard({ card, eaten: 0, kcalTarget: 2100, loading: true }));
    expect(ids(all)).toContain('food-kcal-loading');
    expect(ids(all)).not.toContain('food-kcal-headline');
    expect(ids(all)).not.toContain('food-kcal-caption');
    expect(ids(all).filter((i) => i?.startsWith('food-bar-'))).toEqual([]);
    expect(ids(all).filter((i) => i?.startsWith('food-track-'))).toEqual([]);
    expect(all.filter((e) => e.type === 'Skeleton').length).toBe(8);
    expect(all.find((e) => (e.props as { label?: string }).label === 'Loading')).toBeTruthy();
  });
  it('Dark: the shapes take the card\'s track colour, because the card itself is filled with the loading colour', () => {
    const all = walk(KcalCard({ card, eaten: 0, kcalTarget: 2100, loading: true }));
    const shapes = all.filter((e) => e.type === 'Skeleton');
    expect(shapes.map((e) => (e.props as { color?: string }).color)).toEqual(Array(8).fill('t'));
  });

  it('shows the numbers at once when the food is known', () => {
    const all = walk(KcalCard({ card, eaten: 500, kcalTarget: 2100 }));
    expect(ids(all)).toContain('food-kcal-headline');
    expect(all.filter((e) => e.type === 'Skeleton')).toEqual([]);
  });

  it('says "Your coach hasn\'t set targets yet" only once the targets were read and there are none', () => {
    const texts = (props: object) => walk(KcalCard({ card: { hasTargets: false, bars } as never, ...props })).filter((e) => e.type === 'Text').map((e) => e.props.children);
    const line = "Your coach hasn't set targets yet";
    expect(texts({ loading: true, noTargetsLine: false })).not.toContain(line);
    expect(texts({ noTargetsLine: false })).not.toContain(line);
    expect(texts({ noTargetsLine: true })).toContain(line);
  });

  it('keeps the add row while loading', () => {
    const all = walk(KcalCard({ card, loading: true, children: { type: 'AddRow', props: { testID: 'add-row' } } as never }));
    expect(ids(all)).toContain('add-row');
  });
});
