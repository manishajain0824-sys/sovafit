import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Called as functions (no renderer): React Native's primitives are plain tags.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios' }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({}) }));
vi.mock('@/theme/theme', () => ({ palette: { copperText: 'copper' }, pressedOpacity: 0.75, inputFill: 'x', space: { 6: 24 } }));
vi.mock('@/lib/large-text', () => ({ LARGE_TEXT_SCALE: 1.5 }));
vi.mock('./food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-ui', () => ({ FoodChip: 'FoodChip' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));

const { AmountPicker } = await import('./amount-picker');
const { FoodByline } = await import('./food-byline');

type P = { testID?: string; style?: unknown; accessibilityLabel?: string; accessibilityElementsHidden?: boolean; children?: unknown };
type El = { type: unknown; props: P };
const expand = (n: unknown): El | string | null => {
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (!n || typeof n !== 'object' || !('props' in n)) return null;
  const el = n as El;
  if (typeof el.type === 'function') return expand((el.type as (p: P) => unknown)(el.props));
  return { type: el.type, props: { ...el.props, children: [el.props.children].flat(3).map(expand).filter((c) => c !== null) } };
};
const all = (n: El | string | null, out: El[] = []): El[] => {
  if (n && typeof n === 'object') {
    out.push(n);
    (n.props.children as (El | string)[]).forEach((c) => all(c, out));
  }
  return out;
};
const textOf = (n: El | string): string => (typeof n === 'string' ? n : (n.props.children as (El | string)[]).map(textOf).join(''));

const chip = { label: '2 waffles (70 g)', grams: 70 };
const picker = (quantity: number | null, oneHeading = false) =>
  expand(AmountPicker({ choices: [chip], serving: chip, onServing: () => undefined, quantityText: String(quantity ?? ''), onQuantityText: () => undefined, quantity, oneHeading })) as El;
/** The view whose own children include a text with exactly these words. */
const holding = (root: El, words: string) => all(root).find((e) => (e.props.children as (El | string)[]).some((c) => typeof c === 'object' && c.type === 'Text' && textOf(c) === words))!;

describe('amount picker spacing', () => {
  it("puts the total on the Amount heading's row", () => {
    const root = picker(2);
    expect(holding(root, 'Amount')).toBe(holding(root, '140 g in total'));
  });
  it('keeps Serving and Amount as two groups, each heading with its own content', () => {
    const root = picker(2);
    expect(root.props.children).toHaveLength(2);
    expect(textOf(holding(root, 'Serving'))).not.toContain('Amount');
  });
  it('keeps the hint under the stepper when the amount is not usable', () => {
    const root = picker(null);
    expect(all(root).some((e) => e.props.testID === 'amount-grams')).toBe(false);
    const group = root.props.children as El[];
    expect(textOf(group[1])).toContain('Enter an amount above 0');
  });
  it('leaves the "+" box as it was: one Amount heading and no total', () => {
    const root = picker(2, true);
    expect(textOf(root)).not.toContain('in total');
    expect(textOf(root)).not.toContain('Serving');
    expect(root.props.children).toHaveLength(3);
  });
});

describe('the line under a food name', () => {
  const line = (brand: string | null, saved: boolean | null) => expand(FoodByline({ brand, saved })) as El | null;
  it('shows brand and saved with a dot between', () => {
    expect(textOf(line('Eggo', true)!)).toBe('Eggo  ·  ✓ Saved to Saved > Foods');
  });
  it('shows one of them without a dot, and nothing for neither', () => {
    expect(textOf(line('Eggo', false)!)).toBe('Eggo');
    expect(textOf(line(null, true)!)).toBe('✓ Saved to Saved > Foods');
    expect(line(null, false)).toBeNull();
  });
  it('keeps the place of a save still on its way, unseen and unread', () => {
    const pending = line('Eggo', null)!;
    expect(textOf(pending)).toBe(textOf(line('Eggo', true)!));
    expect(JSON.stringify(pending)).toContain('transparent');
    expect(pending.props.accessibilityLabel).toBe('Eggo');
    expect(pending.props.testID).toBeUndefined();
    expect(line(null, null)!.props.accessibilityElementsHidden).toBe(true);
  });
});

describe('the food page at large text', () => {
  const page = readFileSync(join(__dirname, '../../app/(app)/food/detail.tsx'), 'utf8');
  it('scrolls the line under the name with the page, so the fixed header never fills the screen', () => {
    expect(page).toContain('{largeText ? null : byline}');
    expect(page).toContain('{largeText ? byline : null}');
  });
  it('stops the title growing where other sheet titles do', () => {
    expect(page).toContain('maxFontSizeMultiplier={TITLE_MAX_SCALE}');
  });
});

describe('the food name at large text', () => {
  const page = readFileSync(join(__dirname, '../../app/(app)/food/detail.tsx'), 'utf8');
  it('wraps a long name to three lines at the heading size instead of shrinking it', () => {
    expect(page).toContain('accessibilityRole="header" numberOfLines={3}');
    expect(page).not.toContain('minimumFontScale');
  });
  it('drops the fixed line height, so a name shrunk to fit has no gap between its two lines', () => {
    expect(page).toContain('largeText && { lineHeight: undefined }');
  });
});

describe('the round minus and plus at large text', () => {
  const picker = readFileSync(join(__dirname, 'amount-picker.tsx'), 'utf8');
  it('stops the sign growing before it outgrows its 48 pt circle', () => {
    for (const sign of ['−', '+']) expect(picker).toContain(`<Text style={font(800, 24)} maxFontSizeMultiplier={LARGE_TEXT_SCALE}>${sign}</Text>`);
  });
});
