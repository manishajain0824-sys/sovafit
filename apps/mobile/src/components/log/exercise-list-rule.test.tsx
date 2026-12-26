import { describe, expect, it, vi } from 'vitest';

// Called as functions (no renderer): React Native's primitives are plain tags. kit-parts is the real one.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ fontScale: 1 }) }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@/components/ui', () => ({ Card: 'Card' }));
vi.mock('@/components/today/icons', () => ({ PlusIcon: 'PlusIcon' }));
vi.mock('@/components/ui/painter-style', () => ({ ladderText: () => ({}), sectionLabelSpacing: {} }));
vi.mock('../ui/painter-style', () => ({ ladderText: () => ({}), sectionLabelSpacing: {} }));
vi.mock('@/components/ui/kit-parts', () => import('../ui/kit-parts'));
vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.75, TITLE_MAX_SCALE: 1.8 }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', text: () => ({}) }) }));

const { ExerciseList } = await import('./summary-cards');
const { SectionLabel } = await import('../ui/kit-parts');

type El = { type: unknown; props: { children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const nameOf = (e: El) => (typeof e.type === 'function' ? e.type.name : e.type);

/** What stands beside the words "Exercise progress". */
const heading = (inPost?: boolean) => {
  const label = walk(ExerciseList({ rows: [], ...(inPost ? { inPost } : {}) })).find((e) => e.type === SectionLabel)!;
  return walk(SectionLabel(label.props as Parameters<typeof SectionLabel>[0])).map(nameOf);
};

describe('the Exercise progress heading', () => {
  it('stands alone on an opened post, as drawn', () => {
    expect(heading(true)).toContain('Text');
    expect(heading(true)).not.toContain('SectionRule');
  });

  it('keeps its line on the Workout Summary', () => {
    expect(heading()).toContain('SectionRule');
  });
});
