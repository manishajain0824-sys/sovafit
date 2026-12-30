import { describe, expect, it, vi } from 'vitest';
import type { SummaryView } from '@caltracker/shared';

// Called as functions (no renderer): the cards are plain tags, so what is drawn and in what order can be read.
vi.mock('react', () => ({ forwardRef: (render: unknown) => ({ render }) }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View' }));
vi.mock('./summary-cards', () => ({
  BigTotalCard: 'BigTotalCard',
  CompareCard: 'CompareCard',
  ExerciseList: 'ExerciseList',
  StatsStrip: 'StatsStrip',
  SummaryHeroCard: 'SummaryHeroCard',
}));
vi.mock('./amrap-summary-cards', () => ({ AmrapSummaryView: 'AmrapSummaryView' }));
vi.mock('@/components/ui/logo', () => ({ Logo: 'Logo' }));
vi.mock('@/components/ui/painter-style', () => ({ ladderText: () => ({}) }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'dark' }) }));

const { SummaryResult } = await import('./summary-result');
const { SummaryPicture } = await import('./summary-picture');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') return walk((el.type as (p: unknown) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};

const rows = [{ exerciseId: 'a' }];
const firstView = {
  known: true,
  hero: { ringText: '—' },
  stats: { value: '26,230 lb', changeText: '—' },
  compare: { title: 'Total load' },
  rows,
  firstTotal: { valueText: '26,230 lb', caption: 'total weight lifted' },
} as unknown as SummaryView;
const comparedView = { ...firstView, hero: { ringText: '6/8' }, firstTotal: null } as unknown as SummaryView;

const cards = (view: SummaryView, still?: boolean) => walk(SummaryResult({ view, still })).filter((e) => typeof e.type === 'string');
const names = (view: SummaryView) => cards(view).map((e) => e.type);

describe('the summary’s result cards', () => {
  it('a first time: the session card without its circle, the big total, the rows; no comparison cards', () => {
    expect(names(firstView)).toEqual(['SummaryHeroCard', 'BigTotalCard', 'ExerciseList']);
    expect(cards(firstView)[0].props.ring).toBe(false);
  });
  it('with a past workout: the comparison parts as before', () => {
    expect(names(comparedView)).toEqual(['SummaryHeroCard', 'StatsStrip', 'CompareCard', 'ExerciseList']);
    expect(cards(comparedView)[0].props.ring).toBe(true);
  });
  it('passes "still" to every card for the saved picture', () => {
    for (const v of [firstView, comparedView]) expect(cards(v, true).every((e) => e.props.still === true)).toBe(true);
  });
});

describe('the saved summary picture', () => {
  const draw = () => {
    const picture = SummaryPicture as unknown as { render: (p: unknown, ref: unknown) => unknown };
    return walk(picture.render({ name: 'Leg day', line: 'Tue, Dec 29 · 18 of 25 sets · 50 min', view: firstView, onReady: () => undefined }, null));
  };
  it('has the logo, the title, the name, the date line and the cards, in that order', () => {
    const tree = draw();
    const order = tree.flatMap((e) => (e.type === 'Text' ? [e.props.children] : typeof e.type === 'string' && e.type !== 'View' ? [e.type] : []));
    expect(order).toEqual(['Logo', 'Workout summary', 'Leg day', 'Tue, Dec 29 · 18 of 25 sets · 50 min', 'SummaryHeroCard', 'BigTotalCard', 'ExerciseList']);
  });
  it('is 420 wide, kept in the native tree for the capture, with words that do not grow', () => {
    const tree = draw();
    expect(tree[0].props.collapsable).toBe(false);
    expect(JSON.stringify(tree[0].props.style)).toContain('"width":420');
    expect(tree.filter((e) => e.type === 'Text').every((e) => e.props.maxFontSizeMultiplier === 1)).toBe(true);
  });
});

describe('a workout with AMRAPs, on the screen and in the saved picture', () => {
  const amrap = { cards: [{ blockId: 'b' }] as never, details: {}, only: false };
  const view = firstView as unknown as SummaryView;
  const drawn = (only: boolean, still?: boolean) => walk(SummaryResult({ view, amrap: { ...amrap, only }, still })).filter((e) => typeof e.type === 'string');

  it('mixed: the usual cards, then the AMRAP cards', () => {
    expect(drawn(false).map((e) => e.type)).toEqual(['SummaryHeroCard', 'BigTotalCard', 'ExerciseList', 'AmrapSummaryView']);
    expect(drawn(false).at(-1)?.props.hero).toBe(false);
  });

  it('only AMRAPs counted: no weight cards, and the first score is the hero', () => {
    expect(drawn(true).map((e) => e.type)).toEqual(['ExerciseList', 'AmrapSummaryView']);
    expect(drawn(true).at(-1)?.props.hero).toBe(true);
    const comparing = { ...view, firstTotal: undefined } as unknown as SummaryView;
    expect(walk(SummaryResult({ view: comparing, amrap: { ...amrap, only: true } })).map((e) => e.type)).not.toContain('StatsStrip');
  });

  it('the saved picture draws the same AMRAP cards, still', () => {
    const picture = walk((SummaryPicture as unknown as { render: (p: unknown, r: unknown) => unknown }).render({ name: 'E2E', line: 'x', view, amrap }, null));
    expect(picture.find((e) => e.type === 'AmrapSummaryView')?.props.still).toBe(true);
  });
});
