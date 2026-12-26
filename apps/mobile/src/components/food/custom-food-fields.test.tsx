import { describe, expect, it, vi } from 'vitest';
import { emptyCustomFoodForm, type CustomFoodForm } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives and the hook-using kit parts are plain tags here.
vi.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: false }, StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));
vi.mock('@/components/food/food-ui', () => ({ FoodChip: 'FoodChip' }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText', Segment: 'Segment' }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({ keyboardType: 'decimal-pad' }) }));
vi.mock('@/theme/theme', () => ({ inputFill: 'fill', palette: { line: 'line', danger: 'danger' } }));

const { NutrientCards, PerAmountCard, isMoreField } = await import('./custom-food-fields');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
// Expands the hook-free NumberInput so its box and message show up; leaves everything else as a tag.
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function' && el.type.name === 'NumberInput') return walk((el.type as (p: unknown) => unknown)(el.props), out);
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
    const rows = (main?.props.children as unknown[]).flat().filter((e): e is El => !!e && typeof e === 'object' && Array.isArray((e as El).props.children));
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
