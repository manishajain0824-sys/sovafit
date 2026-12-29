import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// Called as functions (no renderer): React Native's primitives and the kit parts are plain tags.
const big = { on: false };
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View' }));
vi.mock('@/components/ui', () => ({ Card: 'Card' }));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/components/log/exercise-thumb', () => ({ ExerciseThumb: 'Thumb' }));
vi.mock('@/lib/amrap-scores-run', () => ({ amrapScores: { load: vi.fn() } }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: null }) }));
vi.mock('@/lib/use-exercise-details', () => ({ useExerciseDetails: () => ({}) }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => big.on }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: () => 'sans' }));
vi.mock('@/theme/theme', () => ({ palette: {} }));
vi.mock('@/lib/large-text', () => ({ SUMMARY_MAX_SCALE: 1.6 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), space: { 2.5: 10, 3: 12, 4.5: 18 } }) }));

const { AmrapSummaryView } = await import('./amrap-summary-cards');

type El = { type: unknown; props: Record<string, unknown> };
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
const words = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => [e.props.children].flat().join(''));

const card = (times: number, compare: string | null = 'Your best so far. Last time: 13 rounds') => ({
  blockId: 'b',
  label: 'AMRAP · 20 min',
  rounds: '14 rounds',
  compare,
  totals: [{ logExerciseId: 'l1', exerciseId: 'e1', name: 'Pull-ups', total: 70 }],
  times: Array.from({ length: times }, (_, i) => ({ label: `Round ${i + 1}`, time: '1:24', spoken: `Round ${i + 1}, 1:24` })),
});
const draw = (cards: ReturnType<typeof card>[], hero = true) => walk(AmrapSummaryView({ cards, details: {}, hero }));
const columns = (els: El[]) => els.filter((e) => String(e.props.testID).startsWith('summary-amrap-column-'));
const rowsIn = (col: El) => walk(col.props.children).filter((e) => e.props.accessible === true).map((e) => e.props.accessibilityLabel);

describe('the AMRAP cards of the summary (drawing frame 10)', () => {
  it('score, compare line, reps in total and time per round, with accent cards under a hero card', () => {
    const els = draw([card(14)]);
    expect(words(els)).toEqual(expect.arrayContaining(['AMRAP · 20 min', '14 rounds', 'Your best so far. Last time: 13 rounds', 'Reps in total', 'Pull-ups', '70', 'Time per round']));
    expect(els.filter((e) => e.type === 'Card').map((e) => [e.props.variant, e.props.accent ?? false])).toEqual([['hero', false], ['l1', true], ['l1', true]]);
  });

  it('every round time, in two columns: the first half left', () => {
    const [left, right] = columns(draw([card(14)]));
    expect(rowsIn(left)).toHaveLength(7);
    expect(rowsIn(right)).toEqual(Array.from({ length: 7 }, (_, i) => `Round ${i + 8}, 1:24`));
    expect(columns(draw([card(5)])).map((c) => rowsIn(c).length)).toEqual([3, 2]);
  });

  it('one column at large text', () => {
    big.on = true;
    expect(columns(draw([card(14)])).map((c) => rowsIn(c).length)).toEqual([14]);
    big.on = false;
  });

  it('no compare line the first time, no time card at 0 rounds', () => {
    const els = draw([card(0, null)]);
    expect(words(els).join()).not.toMatch(/Last time|best|Time per round/);
  });

  it('only one hero card on the screen: none when another card is the hero, one for two AMRAPs', () => {
    const variants = (els: El[]) => els.filter((e) => e.type === 'Card').map((e) => e.props.variant);
    expect(variants(draw([card(1)], false))).not.toContain('hero');
    expect(variants(draw([card(1), { ...card(1), blockId: 'c' }])).filter((v) => v === 'hero')).toHaveLength(1);
  });
});

describe('the summary screen', () => {
  const screen = readFileSync(new URL('../../app/(app)/log/[id]/summary.tsx', import.meta.url), 'utf8');
  it('draws the AMRAP cards, counts their exercises, and keeps today\'s cards unless only AMRAPs counted', () => {
    expect(screen).toContain('<AmrapSummary log={log} hero={amrapOnly} />');
    expect(screen).toContain('exerciseCountLabel(shape.exercises)');
    expect(screen).toContain('view?.hero && !amrapOnly');
    expect(screen).toContain('view?.stats && !amrapOnly');
    expect(screen).toContain('view?.compare && !amrapOnly');
  });
});
