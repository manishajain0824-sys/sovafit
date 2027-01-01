import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: false }, StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({}) }));
vi.mock('@/theme/theme', () => ({ inputFill: 'x', palette: {}, pressedOpacity: 0.75 }));

const { ManualLabelFields } = await import('./manual-label-fields');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; accessibilityState?: { expanded?: boolean; disabled?: boolean }; disabled?: boolean; onPress?: () => void; onChangeText?: (v: string) => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const none = { sugar: '', addedSugar: '', fiber: '', satFat: '', sodium: '' };
const tree = (over: Partial<Parameters<typeof ManualLabelFields>[0]> = {}) =>
  walk(ManualLabelFields({ text: none, onChange: () => undefined, open: false, onToggle: () => undefined, natural: null, ...over }));
const ids = (els: El[]) => els.map((e) => e.props.testID).filter(Boolean);

describe('ManualLabelFields', () => {
  it('is folded by default: only the header row shows', () => {
    const els = tree();
    expect(ids(els)).toEqual(['add-manual-more', 'add-manual-more-toggle']);
    expect(els.find((e) => e.props.testID === 'add-manual-more-toggle')?.props.accessibilityState).toEqual({ expanded: false, disabled: false });
  });
  it('opens with the five fields in the drawn order', () => {
    expect(ids(tree({ open: true }))).toEqual(['add-manual-more', 'add-manual-more-toggle', 'add-manual-sugar', 'add-manual-addedSugar', 'add-manual-fiber', 'add-manual-satFat', 'add-manual-sodium', 'add-manual-more-spacer']); // spacer: Sodium stays half wide
  });
  it('reports the tap and the typing', () => {
    const onToggle = vi.fn();
    const onChange = vi.fn();
    const els = tree({ open: true, onToggle, onChange });
    els.find((e) => e.props.testID === 'add-manual-more-toggle')?.props.onPress?.();
    els.find((e) => e.props.testID === 'add-manual-fiber')?.props.onChangeText?.('4');
    expect(onToggle).toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('fiber', '4');
  });
  it('stays open, and cannot be folded, while a number is typed', () => {
    const els = tree({ text: { ...none, sodium: '480' } });
    expect(ids(els)).toContain('add-manual-sodium');
    expect(els.find((e) => e.props.testID === 'add-manual-more-toggle')?.props.accessibilityState).toEqual({ expanded: true, disabled: true });
  });
  it('stays open when the last box is cleared after Log opened it for a label problem', () => {
    const els = tree({ open: true, text: none });
    expect(ids(els)).toContain('add-manual-sodium');
    expect(els.find((e) => e.props.testID === 'add-manual-more-toggle')?.props.accessibilityState).toEqual({ expanded: true, disabled: false });
  });
  it('can carry the Create form\'s heading, read out in full', () => {
    const els = tree({ heading: { strong: 'Sugar, fiber, sodium', soft: 'optional' } });
    expect(els.find((e) => e.props.testID === 'add-manual-more-toggle')?.props.accessibilityLabel).toBe('Sugar, fiber, sodium, optional');
    expect(tree().find((e) => e.props.testID === 'add-manual-more-toggle')?.props.accessibilityLabel).toBe('More from the label (optional)');
  });
  it('under the Create form\'s heading has a line above only, no second divider below (picture v9)', () => {
    type Styled = { props: { style?: (s: { pressed: boolean }) => unknown } };
    const edge = (els: El[]) => {
      const head = els.find((e) => e.props.testID === 'add-manual-more-toggle') as unknown as Styled;
      const style = [head.props.style?.({ pressed: false })].flat(Infinity) as ({ borderTopWidth?: number; borderBottomWidth?: number } | false)[];
      return Object.assign({}, ...style.filter(Boolean)) as { borderTopWidth?: number; borderBottomWidth?: number };
    };
    const created = edge(tree({ heading: { strong: 'Sugar, fiber, sodium', soft: 'optional' } }));
    expect(created.borderTopWidth).toBe(1);
    expect(created.borderBottomWidth ?? 0).toBe(0);
    expect(edge(tree()).borderBottomWidth).toBe(1);
  });

  it('shows the natural sugar note only when open and worked out', () => {
    expect(ids(tree({ open: true, natural: 12 }))).toContain('add-manual-natural-sugar');
    expect(ids(tree({ open: false, natural: 12 }))).not.toContain('add-manual-natural-sugar');
    expect(ids(tree({ open: true, natural: null }))).not.toContain('add-manual-natural-sugar');
  });
});
