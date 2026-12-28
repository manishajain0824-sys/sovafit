import { describe, expect, it, vi } from 'vitest';
import { emptyCustomFoodForm, type CustomFoodForm } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives and the hook-using kit parts are plain tags here.
vi.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: false }, StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));
vi.mock('@/components/food/food-ui', () => ({ FoodChip: 'FoodChip' }));
vi.mock('@/components/food/label-ui', () => ({ CheckTag: 'CheckTag', PreparedNotice: 'PreparedNotice' }));
vi.mock('@/components/ui', () => ({ Card: 'Card', Divider: 'Divider', ErrorText: 'ErrorText', Segment: 'Segment' }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({ keyboardType: 'decimal-pad' }) }));
vi.mock('@/theme/theme', () => ({ inputFill: 'fill', palette: { line: 'line', danger: 'danger', warning: 'warning' } }));

const { LabelNumbersCard, NutrientCards, PerAmountCard, isMoreField } = await import('./custom-food-fields');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
// Expands the hook-free NumberInput so its box and message show up; leaves everything else as a tag.
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function' && (el.type.name === 'NumberInput' || el.type.name === 'MainGrid')) return walk((el.type as (p: unknown) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};
const texts = (els: El[]) =>
  els
    .filter((e) => e.type === 'Text' || e.type === 'ErrorText')
    .flatMap((e) => [e.props.children].flat(3))
    .filter((c): c is string => typeof c === 'string')
    .join(' | ');
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id);

const common = (form: Partial<CustomFoodForm> = {}, errors = {}) => ({ form: { ...emptyCustomFoodForm(), ...form }, errors, onChange: vi.fn(), onBlur: vi.fn(), scheme: 'light' as const });
const cards = (form: Partial<CustomFoodForm> = {}, errors = {}) => walk(NutrientCards({ ...common(form, errors), natural: null }));
const perCard = (form: Partial<CustomFoodForm> = {}, errors = {}) => walk(PerAmountCard({ ...common(form, errors), onUnit: vi.fn(), onMode: vi.fn(), onPiece: vi.fn() }));

describe('Create a food form', () => {
  it('puts Calories, Protein, Carbs and Fat in an even 2-column grid', () => {
    const main = byId(cards(), 'custom-main');
    // The grid is its own piece now (shared with the label photo form): open it, then the same checks as before.
    const open = (e: unknown): unknown[] => (e && typeof e === 'object' && typeof (e as El).type === 'function' ? [((e as El).type as (p: unknown) => El)((e as El).props).props.children].flat(2) : [e]);
    const rows = (main?.props.children as unknown[]).flat().flatMap(open).filter((e): e is El => !!e && typeof e === 'object' && Array.isArray((e as El).props.children));
    expect(rows.map((r) => (r.props.style as { flexDirection?: string }).flexDirection)).toEqual(['row', 'row']);
    // Each cell takes an equal share of the row.
    for (const r of rows) for (const cell of r.props.children as El[]) expect(cell.props.style).toEqual({ flex: 1 });
    expect(rows.map((r) => walk(r.props.children).filter((e) => e.type === 'FoodInput').map((e) => e.props.testID))).toEqual([
      ['custom-kcal', 'custom-protein'],
      ['custom-carbs', 'custom-fat'],
    ]);
  });

  it('folds "More from the label" away until opened', () => {
    const closed = walk(byId(cards(), 'custom-more')?.props.children);
    expect(texts(closed)).toMatch(/^More from the label/);
    expect(closed.filter((e) => e.type === 'FoodInput')).toEqual([]);
    expect(byId(closed, 'custom-more-toggle')?.props.accessibilityState).toEqual({ expanded: false, disabled: false });
  });

  it('puts everything else under "More from the label" once opened', () => {
    const els = walk(NutrientCards({ ...common(), natural: null, moreOpen: true }));
    const more = walk(byId(els, 'custom-more')?.props.children);
    expect(more.filter((e) => e.type === 'FoodInput').map((e) => e.props.testID)).toEqual(['custom-sugar', 'custom-addedSugar', 'custom-fiber', 'custom-satFat', 'custom-sodium']);
  });

  it('stays open when one of its numbers is filled in or has a problem', () => {
    const filled = walk(byId(cards({ fiber: '3' }), 'custom-more')?.props.children);
    expect(filled.filter((e) => e.type === 'FoodInput')).toHaveLength(5);
    const bad = walk(byId(cards({}, { sodium: 'Too big' }), 'custom-more')?.props.children);
    expect(bad.filter((e) => e.type === 'FoodInput')).toHaveLength(5);
    // The toggle reads as disabled while a number holds it open.
    expect(byId(filled, 'custom-more-toggle')?.props.accessibilityState).toEqual({ expanded: true, disabled: true });
  });

  it('knows which fields sit under "More from the label"', () => {
    expect(['sugar', 'addedSugar', 'fiber', 'satFat', 'sodium'].every((k) => isMoreField(k as never))).toBe(true);
    expect(['kcal', 'protein', 'carbs', 'fat'].some((k) => isMoreField(k as never))).toBe(false);
  });

  it('starts every number box empty, with no "0" placeholder and no "Optional." hint', () => {
    const els = [...walk(NutrientCards({ ...common(), natural: null, moreOpen: true })), ...perCard()];
    const boxes = els.filter((e) => e.type === 'FoodInput' && e.props.testID !== 'custom-per');
    expect(boxes).toHaveLength(9);
    for (const b of boxes) {
      expect(b.props.value, String(b.props.testID)).toBe('');
      expect(b.props.placeholder, String(b.props.testID)).toBeUndefined();
    }
    expect(texts(els)).not.toMatch(/optional|Read it off the label/i);
  });

  it('shows "Values per 100 g" by default, editable, with a g / ml switch', () => {
    const els = perCard();
    expect(texts(els)).toMatch(/^Values per/);
    expect(byId(els, 'custom-mode')?.props.value).toBe('amount');
    expect((byId(els, 'custom-mode')?.props.options as { label: string }[]).map((o) => o.label)).toEqual(['An amount', '1 piece']);
    expect(byId(els, 'custom-weight')).toBeUndefined();
    expect(byId(els, 'custom-per')?.props.value).toBe('100');
    expect(byId(els, 'custom-per-unit')?.props.value).toBe('g');
    expect((byId(els, 'custom-per-unit')?.props.options as { value: string }[]).map((o) => o.value)).toEqual(['g', 'ml']);
    expect(texts(els)).toMatch(/also becomes 1 serving when you log it/);
  });

  it('reads each number out per the amount', () => {
    expect(byId(cards({ per: '40' }), 'custom-protein')?.props.accessibilityLabel).toBe('Protein in g per 40 g');
    expect(byId(cards({ per: '250', perUnit: 'ml' }), 'custom-kcal')?.props.accessibilityLabel).toBe('Calories in kcal per 250 ml');
  });

  it('shows a short message under an empty required field, and under a bad amount', () => {
    const els = cards({}, { kcal: 'Needed (0 is fine).' });
    expect(byId(els, 'custom-kcal-error')?.props.children).toBe('Needed (0 is fine).');
    expect(byId(els, 'custom-protein-error')).toBeUndefined();
    expect(byId(perCard({ per: '' }, { per: 'Type an amount from 1 to 5000.' }), 'custom-per-error')?.props.children).toBe('Type an amount from 1 to 5000.');
  });

  it('passes typing and the unit switch back to the screen', () => {
    const c = common();
    const onUnit = vi.fn();
    const els = walk(PerAmountCard({ ...c, onUnit, onMode: vi.fn(), onPiece: vi.fn() }));
    (byId(els, 'custom-per')?.props.onChangeText as (v: string) => void)('40');
    expect(c.onChange).toHaveBeenCalledWith('per', '40');
    (byId(els, 'custom-per-unit')?.props.onChange as (v: string) => void)('ml');
    expect(onUnit).toHaveBeenCalledWith('ml');
    const grid = walk(NutrientCards({ ...c, natural: null }));
    (byId(grid, 'custom-fat')?.props.onChangeText as (v: string) => void)('6');
    expect(c.onChange).toHaveBeenCalledWith('fat', '6');
  });

  it('heads the numbers with what they are for', () => {
    expect(texts(cards())).toMatch(/^For 100 g/);
    expect(texts(cards({ mode: 'piece', piece: 'bar' }))).toMatch(/^For 1 bar/);
  });

  it('1 piece: asks what one is called and its weight, in place of the amount', () => {
    const els = perCard({ mode: 'piece' });
    expect(byId(els, 'custom-per')).toBeUndefined();
    expect(els.filter((e) => e.type === 'FoodChip').map((e) => [e.props.label, e.props.selected])).toEqual([['piece', true], ['bar', false], ['slice', false], ['Your own word', false]]);
    expect(texts(els).replaceAll(' | ', '')).toContain('Weight of 1 piece');
    expect(texts(els).replaceAll(' | ', '')).toContain('Needed, so you can log it by the piece or in grams.');
    expect(byId(els, 'custom-weight')?.props.accessibilityLabel).toBe('Weight of 1 piece in grams');
    expect(byId(els, 'custom-ownWord')).toBeUndefined();
  });

  it('1 piece: "Your own word" opens a box for it, and the word is used everywhere', () => {
    const els = perCard({ mode: 'piece', piece: 'own', ownWord: 'katori' });
    expect(byId(els, 'custom-ownWord')?.props.value).toBe('katori');
    expect(texts(els).replaceAll(' | ', '')).toContain('Weight of 1 katori');
    expect(byId(cards({ mode: 'piece', piece: 'own', ownWord: 'katori' }), 'custom-kcal')?.props.accessibilityLabel).toBe('Calories in kcal per 1 katori');
  });

  it('1 piece: a missing weight shows its message in place of the hint', () => {
    const els = perCard({ mode: 'piece', piece: 'bar' }, { weight: 'Enter the weight of 1 bar in grams.' });
    expect(byId(els, 'custom-weight-error')?.props.children).toBe('Enter the weight of 1 bar in grams.');
    expect(texts(els)).not.toContain('Needed, so');
  });

  it('1 piece: the check line sits under the numbers once the weight is there', () => {
    const f = { mode: 'piece', piece: 'bar', kcal: '200' } as const;
    expect(byId(cards({ ...f, weight: '40' }), 'custom-piece-check')?.props.children).toBe('1 bar (40 g) = 200 kcal. That is 500 kcal per 100 g.');
    expect(byId(cards(f), 'custom-piece-check')).toBeUndefined();
  });

  it('1 piece: passes the mode, the word and the weight back to the screen', () => {
    const [c, onMode, onPiece] = [common({ mode: 'piece', piece: 'own' }), vi.fn(), vi.fn()];
    const els = walk(PerAmountCard({ ...c, onUnit: vi.fn(), onMode, onPiece }));
    (byId(els, 'custom-mode')?.props.onChange as (v: string) => void)('amount');
    expect(onMode).toHaveBeenCalledWith('amount');
    (byId(els, 'custom-piece-slice')?.props.onPress as () => void)();
    expect(onPiece).toHaveBeenCalledWith('slice');
    (byId(els, 'custom-weight')?.props.onChangeText as (v: string) => void)('40');
    expect(c.onChange).toHaveBeenCalledWith('weight', '40');
  });
});

describe('Create a food form at large text', () => {
  const LARGEST = 3.1;
  const grid = (fontScale?: number) => walk(NutrientCards({ ...common(), natural: null, fontScale }));
  const inputRows = (els: El[]) => els.filter((e) => e.type === 'View' && (e.props.style as { flexDirection?: string; gap?: number } | undefined)?.gap === 12);

  it('puts the four main numbers one to a row, in the same order', () => {
    const rows = inputRows(grid(LARGEST));
    expect(rows.map((r) => walk(r.props.children).filter((e) => e.type === 'FoodInput').map((e) => e.props.testID))).toEqual([['custom-kcal'], ['custom-protein'], ['custom-carbs'], ['custom-fat']]);
  });

  it('keeps two to a row below the large sizes', () => {
    for (const scale of [undefined, 1, 1.35, 1.49]) {
      expect(inputRows(grid(scale)).map((r) => walk(r.props.children).filter((e) => e.type === 'FoodInput').length)).toEqual([2, 2]);
    }
  });

  it('gives the "Values per" box and its g / ml switch the room their text needs', () => {
    const per = (fontScale?: number) => walk(PerAmountCard({ ...common(), onUnit: vi.fn(), onMode: vi.fn(), onPiece: vi.fn(), fontScale }));
    const normal = per();
    expect(byId(normal, 'custom-per')?.props.wrapStyle).toEqual({ width: 96 });
    expect(byId(normal, 'custom-per-unit')?.props.hug).toBe(false);
    const big = per(LARGEST);
    expect((byId(big, 'custom-per')?.props.wrapStyle as { width: number }).width).toBeGreaterThan(150);
    expect(byId(big, 'custom-per-unit')?.props.hug).toBe(true);
    // The switch's holder no longer has the fixed 112 that cut "ml" off.
    const holder = big.find((e) => e.type === 'View' && [e.props.children].flat().some((c) => (c as El | null)?.props?.testID === 'custom-per-unit'));
    expect((holder?.props.style as { width?: number }).width).toBeUndefined();
  });

  it('the label photo card follows the same rules', () => {
    const marks = { check: [], kcalFrom: null, prepared: false } as never;
    const card = walk(LabelNumbersCard({ ...common({ per: '100', kcal: '380' }), marks, onUnit: vi.fn(), onMode: vi.fn(), onPiece: vi.fn(), fontScale: LARGEST }));
    expect(inputRows(card).map((r) => walk(r.props.children).filter((e) => e.type === 'FoodInput').map((e) => e.props.testID))).toEqual([['custom-kcal'], ['custom-protein'], ['custom-carbs'], ['custom-fat']]);
    expect(byId(card, 'custom-per-unit')?.props.hug).toBe(true);
  });
});

describe('Create a food form filled from a label photo', () => {
  type Marks = { check: string[]; kcalFrom: string | null; prepared: boolean };
  const marks = (m: Partial<Marks> = {}) => ({ check: [], kcalFrom: null, prepared: false, ...m }) as never;
  const read = { per: '100', kcal: '380', protein: '9', carbs: '68', fat: '' };
  const labelCard = (form: Partial<CustomFoodForm> = {}, m: Partial<Marks> = {}, errors = {}) =>
    walk(LabelNumbersCard({ ...common({ ...read, ...form }, errors), marks: marks(m), onUnit: vi.fn(), onMode: vi.fn(), onPiece: vi.fn() }));
  const more = (form: Partial<CustomFoodForm> = {}, m: Partial<Marks> = {}) => walk(NutrientCards({ ...common(form), marks: marks(m), natural: null, withoutMain: true }));
  const boxStyle = (els: El[], id: string) => (byId(els, id)?.props.style as unknown[]).flat().filter(Boolean);

  it('is ONE main card: the amount, a thin line, then the four numbers, with no "For 100 g" heading', () => {
    const els = labelCard();
    const card = byId(els, 'custom-label-main');
    expect(card?.type).toBe('Card');
    expect(card?.props.variant).toBe('hero');
    const order = els.map((e) => (e.type === 'Divider' ? 'line' : e.props.testID)).filter((x) => ['custom-mode', 'custom-per', 'line', 'custom-kcal', 'custom-protein', 'custom-carbs', 'custom-fat'].includes(String(x)));
    expect(order).toEqual(['custom-mode', 'custom-per', 'line', 'custom-kcal', 'custom-protein', 'custom-carbs', 'custom-fat']);
    expect(texts(els)).not.toContain('For 100 g');
    expect(texts(els)).toContain("The amount the label's column is for. This also becomes 1 serving when you log it.");
  });

  it('tags only the marked boxes with "Check"', () => {
    const els = labelCard({}, { check: ['kcal', 'protein', 'fat'] });
    expect(els.filter((e) => e.type === 'CheckTag').map((e) => e.props.testID)).toEqual(['custom-kcal-check', 'custom-protein-check', 'custom-fat-check']);
    expect(byId(els, 'custom-kcal')?.props.accessibilityLabel).toBe('Calories in kcal per 100 g, check this against the pack');
    expect(byId(els, 'custom-carbs')?.props.accessibilityLabel).toBe('Carbs in g per 100 g');
  });

  it('gives the amber edge only to a marked box that is EMPTY', () => {
    const els = labelCard({}, { check: ['kcal', 'fat'] });
    expect(boxStyle(els, 'custom-fat')).toContainEqual({ borderColor: 'warning' });
    expect(boxStyle(els, 'custom-kcal')).not.toContainEqual({ borderColor: 'warning' });
    // An empty box that is not marked (the label does not print it) stays plain.
    expect(boxStyle(labelCard({ fat: '' }, { check: [] }), 'custom-fat')).not.toContainEqual({ borderColor: 'warning' });
  });

  it('a real mistake still shows in the danger colour, over the amber edge', () => {
    const style = boxStyle(labelCard({}, { check: ['fat'] }, { fat: 'Enter the fat.' }), 'custom-fat');
    expect(style[style.length - 1]).toEqual({ borderColor: 'danger' });
  });

  it('says where the calories came from, under Calories only', () => {
    const els = labelCard({}, { check: ['kcal'], kcalFrom: 'Worked out from 1,590 kJ' });
    expect(byId(els, 'custom-kcal-from')?.props.children).toBe('Worked out from 1,590 kJ');
    expect(byId(labelCard(), 'custom-kcal-from')).toBeUndefined();
  });

  it('"Values per" not read: an empty amber box, and the reason in place of the usual line', () => {
    const els = labelCard({ per: '' }, { check: ['per'] });
    expect(byId(els, 'custom-per')?.props.value).toBe('');
    expect(boxStyle(els, 'custom-per')).toContainEqual({ borderColor: 'warning' });
    expect(texts(els)).toContain("We couldn't read this. Look for the amount or serving size on the pack.");
    expect(texts(els)).not.toContain('also becomes 1 serving');
    expect(walk(byId(els, 'custom-per-check')?.props.children).some((e) => e.type === 'CheckTag')).toBe(true);
    // The unit keeps its pick.
    expect(byId(els, 'custom-per-unit')?.props.value).toBe('g');
  });

  it('"Values per" read but unsure: the tag, with the usual line', () => {
    const els = labelCard({ per: '30' }, { check: ['per'] });
    expect(boxStyle(els, 'custom-per')).not.toContainEqual({ borderColor: 'warning' });
    expect(texts(els)).toContain('also becomes 1 serving');
    expect(texts(els)).not.toContain("We couldn't read this");
  });

  it('a label for the prepared food says so in place of the usual line', () => {
    const els = labelCard({}, { prepared: true });
    expect(els.some((e) => e.type === 'PreparedNotice')).toBe(true);
    expect(texts(els)).not.toContain('also becomes 1 serving');
    expect(labelCard().some((e) => e.type === 'PreparedNotice')).toBe(false);
  });

  it('1 piece keeps today\'s fields and heading inside the same card', () => {
    const els = labelCard({ mode: 'piece', piece: 'bar' }, { check: ['per'] });
    expect(byId(els, 'custom-per')).toBeUndefined();
    expect(byId(els, 'custom-weight')).toBeDefined();
    expect(texts(els)).toContain('For 1 bar');
    expect(texts(els)).not.toContain("We couldn't read this");
  });

  it('"More from the label" is its own card, open when a box is filled or marked, with the tags', () => {
    expect(byId(more(), 'custom-main')).toBeUndefined();
    const filled = more({ sugar: '22' }, { check: ['addedSugar'] });
    expect(byId(filled, 'custom-more-toggle')?.props.accessibilityState).toEqual({ expanded: true, disabled: true });
    expect(filled.filter((e) => e.type === 'CheckTag').map((e) => e.props.testID)).toEqual(['custom-addedSugar-check']);
    expect(boxStyle(filled, 'custom-addedSugar')).toContainEqual({ borderColor: 'warning' });
    // Marked and empty only: still open, so the box to fill is never folded away.
    expect(more({}, { check: ['sodium'] }).filter((e) => e.type === 'FoodInput').length).toBe(5);
    // Nothing read for it: folded as today.
    expect(more().filter((e) => e.type === 'FoodInput')).toEqual([]);
  });

  it("today's form (not from a photo) has no tag, note or amber edge", () => {
    const els = [...cards({ fat: '' }), ...perCard()];
    expect(els.some((e) => e.type === 'CheckTag' || e.type === 'PreparedNotice' || e.type === 'Card')).toBe(false);
    expect(byId(els, 'custom-main')).toBeDefined();
    expect(byId(els, 'custom-per-card')).toBeDefined();
  });
});

