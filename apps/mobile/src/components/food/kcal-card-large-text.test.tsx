// The calorie card at the largest text sizes (30 Dec): "Protein" and "Carbs" broke inside the word in three columns.
import { describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ large: false }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => env.large }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/theme', () => ({ featureFill: 'f', macroColor: { protein: 'p', carbs: 'c', fat: 'f' }, onFeature: 'o', onFeature2: 'o2', palette: { primary: 'p', fill: 'f' }, trackOnFeature: 't' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ restyled: false, lift: () => ({}), scheme: 'dark' }) }));
vi.mock('@/components/ui/hero', () => ({ Hero: 'Hero' }));
vi.mock('@/components/ui/painter-food', () => ({ kcalCardLight: () => null }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: 'Skeleton' }));
vi.mock('./food-type', () => ({ font: () => ({}) }));

const { KcalCard } = await import('./kcal-card');

type El = { type: unknown; props: { style?: unknown; children?: unknown } };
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

/** The flattened style of each of the three macro columns. */
const columns = () =>
  walk(KcalCard({ card, eaten: 0, kcalTarget: 2000 }))
    .map((e) => Object.assign({}, ...[e.props.style].flat(3).filter(Boolean)) as Record<string, unknown>)
    .filter((s) => s.flexGrow === 1 && s.gap === 2);

describe('KcalCard at the largest text', () => {
  it('keeps three columns at normal sizes, as drawn', () => {
    env.large = false;
    expect(columns().map((s) => s.flexBasis)).toEqual([80, 80, 80]);
  });

  it('gives each macro a full row, so its name stays whole', () => {
    env.large = true;
    expect(columns().map((s) => s.flexBasis)).toEqual(['100%', '100%', '100%']);
  });
});
