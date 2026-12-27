import { describe, expect, it, vi } from 'vitest';

// Called as functions (no renderer): React Native's primitives are plain tags. The kit parts are the real ones.
const win = { fontScale: 1 };
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => win }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));
vi.mock('@/components/ui', () => ({ Card: 'Card' }));
vi.mock('@/components/today/icons', () => ({ PlusIcon: 'PlusIcon' }));
vi.mock('@/components/ui/painter-style', () => ({ ladderText: () => ({}), sectionLabelSpacing: {} }));
vi.mock('../ui/painter-style', () => ({ ladderText: () => ({}), sectionLabelSpacing: {} }));
vi.mock('@/components/ui/kit-parts', () => import('../ui/kit-parts'));
vi.mock('@/theme/theme', () => ({ pressedOpacity: 0.75, TITLE_MAX_SCALE: 1.8 }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', text: () => ({}) }) }));

const { ExerciseList, StatsStrip, SummaryHeroCard } = await import('./summary-cards');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style) ? (Object.assign({}, ...(style as unknown[]).map(flat)) as Record<string, unknown>) : ((style || {}) as Record<string, unknown>);
const at = <T,>(fontScale: number, draw: () => T): T => {
  win.fontScale = fontScale;
  return draw();
};

const hero = { ringText: '6/8', ringFraction: 0.75, headline: 'Stronger session', sentence: 'You improved 6 of 8 exercises.' } as Parameters<typeof SummaryHeroCard>[0]['hero'];
const stats = { value: '12,480 lb', label: 'Total volume', changeText: '+12%', changeTone: 'up' } as Parameters<typeof StatsStrip>[0]['stats'];
const rows = [
  { exerciseId: 'a', name: 'Hyperextension', detail: 'Last 50 lb × 10', pill: 'First time', status: 'first', fill: 0.5, heaviestYet: true },
  { exerciseId: 'b', name: 'Plank', detail: '', pill: null, status: 'same', fill: 0, heaviestYet: false },
] as unknown as Parameters<typeof ExerciseList>[0]['rows'];

const heroTree = (s: number) => at(s, () => walk(SummaryHeroCard({ hero })));
const ringSize = (s: number) => heroTree(s).find((e) => e.type === 'Svg')!.props.width;
const ringWords = (s: number) => heroTree(s).find((e) => e.props.children === hero.ringText)!.props.maxFontSizeMultiplier;

describe('the result card', () => {
  it('is as today at the default size: ring 92, side by side, no size limits on the words', () => {
    const card = heroTree(1).find((e) => e.type === 'Card')!;
    expect(flat(card.props.style)).toMatchObject({ flexDirection: 'row' });
    expect(ringSize(1)).toBe(92);
    expect(heroTree(1).find((e) => e.props.testID === 'summary-headline')!.props.maxFontSizeMultiplier).toBeUndefined();
  });
  it('keeps the ring at 92 just below large text, with its words never growing', () => {
    expect(ringSize(1.49)).toBe(92);
    expect(ringWords(1.49)).toBe(1);
  });
  it('stacks the card, 170 px ring and words stopping at 1.8 from large text', () => {
    const card = heroTree(1.5).find((e) => e.type === 'Card')!;
    expect(flat(card.props.style)).toMatchObject({ flexDirection: 'column' });
    expect(ringSize(1.5)).toBe(170);
    expect(ringWords(1.5)).toBe(1.8);
    expect(heroTree(1.5).find((e) => e.props.testID === 'summary-headline')!.props.maxFontSizeMultiplier).toBe(1.8);
  });
});

describe('Total volume', () => {
  it('stays side by side at the default size and stacks at large text', () => {
    const style = (s: number) => flat(at(s, () => walk(StatsStrip({ stats }))).find((e) => e.type === 'Card')!.props.style);
    expect(style(1.49)).toMatchObject({ flexDirection: 'row' });
    expect(style(1.5)).toMatchObject({ flexDirection: 'column' });
  });
});

describe('the exercise rows', () => {
  const draw = (s: number) => at(s, () => walk(ExerciseList({ rows })));
  const nameCap = (s: number) => draw(s).find((e) => e.props.children === 'Hyperextension')!.props.maxFontSizeMultiplier;
  it('are the side-by-side rows at the default size and just below 1.1', () => {
    for (const s of [1, 1.09]) {
      expect(nameCap(s)).toBeUndefined();
      expect(draw(s).some((e) => e.props.children === 'Last 50 lb ×\u00A010')).toBe(true);
    }
  });
  it('are the stacked rows from 1.1, with words stopping at 2.6 and the set kept together', () => {
    for (const s of [1.1, 1.35, 1.5]) {
      expect(nameCap(s)).toBe(2.6);
      expect(draw(s).some((e) => e.props.children === 'Last 50\u00A0lb ×\u00A010')).toBe(true);
    }
  });
  it('an assisted exercise says Least help yet, on screen and aloud, side by side and stacked', () => {
    const assisted = [{ ...rows[0], name: 'Assisted pull-up', yetText: 'Least help yet' }] as typeof rows;
    for (const s of [1, 1.1]) {
      const drawn = at(s, () => walk(ExerciseList({ rows: assisted })));
      expect(drawn.some((e) => e.props.children === 'Least help yet')).toBe(true);
      expect(drawn.some((e) => e.props.children === 'Heaviest yet')).toBe(false);
      expect(drawn.find((e) => e.props.accessibilityLabel)!.props.accessibilityLabel).toMatch(/, least help yet$/);
    }
  });
  it('draws no bar line for a row without a pill', () => {
    const lines = draw(1.1).filter((e) => flat(e.props.style).flexWrap === 'wrap');
    expect(lines).toHaveLength(1);
  });
});
