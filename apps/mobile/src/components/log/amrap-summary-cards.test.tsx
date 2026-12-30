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
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
vi.mock('@/theme/theme', () => ({ palette: { text: 'ink' } }));
vi.mock('@/lib/large-text', () => ({ SUMMARY_MAX_SCALE: 1.6 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ logText: () => ({}), text: () => ({}), space: { 1.5: 6, 2: 8, 2.5: 10, 3: 12, 4.5: 18 } }) }));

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

const flat = (s: unknown): Record<string, unknown> => Object.assign({}, ...[s].flat(3)) as Record<string, unknown>;
const textEl = (els: El[], word: string) => els.find((e) => e.type === 'Text' && [e.props.children].flat().join('') === word)!;

describe('frame 10 styling (screen review 29 Dec)', () => {
  const two = card(14);

  it('Time per round: bold "Round N" in the text colour, tight rows, no line above the first two of a column', () => {
    const els = draw([two]);
    expect(flat(textEl(els, 'Round 1').props.style)).toMatchObject({ color: 'ink', fontFamily: 'sans-700' });
    for (const col of columns(els)) {
      const rows = walk(col.props.children).filter((e) => e.props.accessible === true);
      expect(rows.map((r) => walk(r.props.children).some((e) => e.type === 'Divider'))).toEqual([false, false, true, true, true, true, true]);
      expect(flat(rows[0].props.style)).toMatchObject({ minHeight: 33 });
      expect(flat(rows[0].props.style).flexWrap === 'wrap' && flat(rows[0].props.style).alignContent !== 'center').toBe(false);
    }
  });

  it('both cards end close under their last row', () => {
    const [, totals, times] = draw([two]).filter((e) => e.type === 'Card');
    expect(flat(totals.props.style).paddingBottom).toBe(6);
    expect(flat(times.props.style).paddingVertical).toBe(8);
  });

  it('Reps in total: the numbers are bigger than the names', () => {
    expect(flat(textEl(draw([two]), '70').props.style)).toMatchObject({ fontSize: 22, fontFamily: 'sans-800' });
  });

  it('the score never breaks inside a word: one line that shrinks to fit', () => {
    expect(textEl(draw([two]), '14 rounds').props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
  });

  it('large text: the name sits over its number, so no name breaks inside a word', () => {
    const stacked = () => draw([two]).find((e) => e.props.testID === 'summary-amrap-total-l1')!;
    expect(stacked()).toBeUndefined();
    big.on = true;
    expect(walk(stacked().props.children).filter((e) => e.type === 'Text').map((e) => e.props.children)).toEqual(['Pull-ups', 70]);
    big.on = false;
  });
});

describe('the summary screen', () => {
  const screen = readFileSync(new URL('../../app/(app)/log/[id]/summary.tsx', import.meta.url), 'utf8');
  it('draws the AMRAP cards, counts their exercises, and keeps today\'s cards unless only AMRAPs counted', () => {
    expect(screen).toContain('exerciseCountLabel(shape.exercises)');
    // Which cards stay is SummaryResult's job (summary-result.test.tsx); the screen and its picture get the same data.
    expect(screen).toContain('const amrapData = useAmrapSummary(log);');
    expect(screen).toContain('const amrap = { ...amrapData, only: shape.amrapOnly };');
    expect(screen).toContain('<SummaryResult view={view} amrap={amrap} />');
    expect(screen).toContain('view={view} amrap={amrap} onReady');
    // Without a view yet, the AMRAP cards still show.
    expect(screen).toContain('<AmrapSummaryView cards={amrap.cards} details={amrap.details} hero={amrap.only} />');
  });
});
