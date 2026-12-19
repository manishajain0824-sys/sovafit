import { describe, expect, it, vi } from 'vitest';
import { emptyCustomFoodForm, type CustomFoodForm } from '@caltracker/shared';

// Called as functions (no renderer): React Native's primitives and the hook-using kit parts are plain tags here.
vi.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: false }, StyleSheet: { create: (s: unknown) => s }, Text: 'Text', View: 'View' }));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText', Segment: 'Segment' }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({ keyboardType: 'decimal-pad' }) }));
vi.mock('@/theme/theme', () => ({ inputFill: 'fill', palette: { line: 'line', danger: 'danger' } }));

const { NutrientCards, PerAmountCard, fieldSummary } = await import('./custom-food-fields');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
// Expands the hook-free NumberInput so its box and message show up; leaves everything else as a tag.
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function' && ['NumberInput', 'MissedNote'].includes(el.type.name)) return walk((el.type as (p: unknown) => unknown)(el.props), out);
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
const perCard = (form: Partial<CustomFoodForm> = {}, errors = {}) => walk(PerAmountCard({ ...common(form, errors), onUnit: vi.fn() }));

describe('Create a food form', () => {
  it('puts Calories, Protein, Carbs and Fat in an even 2-column grid', () => {
    const main = byId(cards(), 'custom-main');
    const rows = main?.props.children as El[];
    expect(rows.map((r) => (r.props.style as { flexDirection?: string }).flexDirection)).toEqual(['row', 'row']);
    // Each cell takes an equal share of the row.
    for (const r of rows) for (const cell of r.props.children as El[]) expect(cell.props.style).toEqual({ flex: 1 });
    expect(rows.map((r) => walk(r.props.children).filter((e) => e.type === 'FoodInput').map((e) => e.props.testID))).toEqual([
      ['custom-kcal', 'custom-protein'],
      ['custom-carbs', 'custom-fat'],
    ]);
  });

  it('puts everything else under "More from the label"', () => {
    const more = walk(byId(cards(), 'custom-more')?.props.children);
    expect(texts(more)).toMatch(/^More from the label/);
    expect(more.filter((e) => e.type === 'FoodInput').map((e) => e.props.testID)).toEqual(['custom-sugar', 'custom-addedSugar', 'custom-fiber', 'custom-satFat', 'custom-sodium']);
  });

  it('starts every number box empty, with no "0" placeholder and no "Optional." hint', () => {
    const els = [...cards(), ...perCard()];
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
    const els = walk(PerAmountCard({ ...c, onUnit }));
    (byId(els, 'custom-per')?.props.onChangeText as (v: string) => void)('40');
    expect(c.onChange).toHaveBeenCalledWith('per', '40');
    (byId(els, 'custom-per-unit')?.props.onChange as (v: string) => void)('ml');
    expect(onUnit).toHaveBeenCalledWith('ml');
    const grid = walk(NutrientCards({ ...c, natural: null }));
    (byId(grid, 'custom-fat')?.props.onChangeText as (v: string) => void)('6');
    expect(c.onChange).toHaveBeenCalledWith('fat', '6');
  });

  it('after a label scan: "Couldn\'t read this" under each box it left empty, a field\'s own message first', () => {
    const missed = new Set(['addedSugar', 'protein', 'per'] as const);
    const els = walk(NutrientCards({ ...common({}, { protein: 'Needed (0 is fine).' }), missed, natural: null }));
    expect(byId(els, 'custom-addedSugar-missed')?.props.children).toBe("Couldn't read this. Type it or leave it.");
    expect(byId(els, 'custom-protein-missed')).toBeUndefined();
    expect(byId(els, 'custom-sugar-missed')).toBeUndefined();
    const per = walk(PerAmountCard({ ...common({ per: '' }), missed, onUnit: vi.fn() }));
    expect(byId(per, 'custom-per-missed')).toBeDefined();
  });

  it('says where "Values per" came from after a scan', () => {
    const els = walk(PerAmountCard({ ...common({ per: '40' }), onUnit: vi.fn(), readFrom: 'per bar (40 g)' }));
    expect(byId(els, 'custom-per-note')?.props.children).toBe('Read from the label: \u201cper bar (40 g)\u201d. Becomes 1 serving when you log it.');
  });

  it('sums up field messages beside Save', () => {
    expect(fieldSummary(0)).toBeNull();
    expect(fieldSummary(1)).toBe('1 field needs attention above.');
    expect(fieldSummary(5)).toBe('5 fields need attention above.');
  });
});
