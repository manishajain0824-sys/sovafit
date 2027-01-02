import { describe, expect, it, vi } from 'vitest';

// "Log and save" on the one Create form: one question, the amount. Called as a function (no renderer).
let fontScale = 1;
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios', isPad: false }, useWindowDimensions: () => ({ fontScale, width: 390 }), Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View',
}));
vi.mock('./food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }), foodText: { muted: {}, heading: {} } }));
vi.mock('./shopping-parts', () => ({ useKeyboardHeight: () => 0 }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({ keyboardType: 'decimal-pad' }) }));
vi.mock('@/components/ui', () => ({ Button: 'Button', ErrorText: 'ErrorText', Segment: 'Segment', TextButton: 'TextButton' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
const keep = { ref: { current: null }, onViewLayout: () => undefined, onBoxLayout: () => undefined, reveal: () => undefined };
vi.mock('@/lib/use-keep-in-view', () => ({ useKeepInView: () => keep }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, inputFill: 'x', palette: {}, pressedOpacity: 0.7 }));

const { SaveFoodSheet } = await import('./save-food-sheet');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const base = { visible: true, amount: '', unit: 'g' as const, error: null, busy: false, onAmount: () => undefined, onUnit: () => undefined, onSave: () => undefined, onClose: () => undefined, onDismiss: () => undefined };
const tree = (over: Partial<Parameters<typeof SaveFoodSheet>[0]> = {}) => walk(SaveFoodSheet({ ...base, ...over }));
const byId = (els: El[], id: string) => els.find((e) => e.props.testID === id);
const texts = (els: El[]) => els.flatMap((e) => (typeof e.props.children === 'string' ? [e.props.children] : []));

describe('SaveFoodSheet', () => {
  it('asks the one question in the approved words', () => {
    const els = tree();
    expect(texts(els)).toContain('Save to my foods');
    expect(texts(els)).toContain('About how much did you have? A guess is fine. Next time you can log more or less of it.');
    expect(byId(els, 'save-food-log')?.props.title).toBe('Log and save');
    expect(texts(els)).toContain('Cancel');
  });

  it('shows Cancel as plain words, not underlined (picture v9), still a button for VoiceOver', () => {
    const els = tree();
    const cancel = byId(els, 'save-food-cancel');
    expect(cancel?.props.accessibilityRole).toBe('button');
    const label = els.find((e) => e.props.children === 'Cancel');
    const style = [label?.props.style].flat(Infinity) as ({ textDecorationLine?: string } | undefined)[];
    expect(style.some((x) => x?.textDecorationLine && x.textDecorationLine !== 'none')).toBe(false);
  });

  it('opens with the number pad up in the amount box', () => {
    const box = byId(tree(), 'save-food-amount');
    expect(box?.props.autoFocus).toBe(true);
    expect(box?.props.keyboardType).toBe('decimal-pad');
    expect(box?.props.placeholder).toBe('e.g. 150');
    expect(box?.props.accessibilityLabel).toBe('How much you had, in grams');
  });

  it('switches g and ml, and says ml out loud', () => {
    const onUnit = vi.fn();
    const seg = byId(tree({ onUnit }), 'save-food-unit');
    expect(seg?.props.options).toEqual([{ value: 'g', label: 'g' }, { value: 'ml', label: 'ml' }]);
    (seg?.props.onChange as (v: string) => void)('ml');
    expect(onUnit).toHaveBeenCalledWith('ml');
    expect(byId(tree({ unit: 'ml' }), 'save-food-amount')?.props.accessibilityLabel).toBe('How much you had, in millilitres');
  });

  it('shows the amount problem under the box, and nothing when there is none', () => {
    expect(byId(tree(), 'save-food-error')).toBeUndefined();
    const err = byId(tree({ error: 'Type how much it was. A guess is fine.' }), 'save-food-error');
    expect(err?.props.children).toBe('Type how much it was. A guess is fine.');
  });

  it('reports typing, save and cancel; saving holds the button', () => {
    const onAmount = vi.fn();
    const onSave = vi.fn();
    const onClose = vi.fn();
    const els = tree({ onAmount, onSave, onClose });
    (byId(els, 'save-food-amount')?.props.onChangeText as (v: string) => void)('150');
    (byId(els, 'save-food-log')?.props.onPress as () => void)();
    (byId(els, 'save-food-cancel')?.props.onPress as () => void)();
    expect(onAmount).toHaveBeenCalledWith('150');
    expect(onSave).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    const busy = byId(tree({ busy: true }), 'save-food-log');
    expect(busy?.props.disabled).toBe(true);
    expect(busy?.props.title).toBe('Saving…');
  });

  it('stacks the box over g | ml at the largest text sizes', () => {
    fontScale = 2;
    expect(byId(tree(), 'save-food-row')?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ flexDirection: 'column' })]));
    fontScale = 1;
    expect(byId(tree(), 'save-food-row')?.props.style).not.toEqual(expect.arrayContaining([expect.objectContaining({ flexDirection: 'column' })]));
  });

  it('at the largest text g | ml are two equal halves, not hugging their words', () => {
    fontScale = 2;
    expect(byId(tree(), 'save-food-unit')?.props.hug).toBeFalsy();
    fontScale = 1;
  });

  it('scrolls the amount box above the number pad when it has the focus', () => {
    const els = tree();
    const scroll = els.find((e) => e.type === 'ScrollView');
    expect(scroll?.props.ref).toBe(keep.ref);
    expect(scroll?.props.onLayout).toBe(keep.onViewLayout);
    expect(byId(els, 'save-food-row')?.props.onLayout).toBe(keep.onBoxLayout);
    expect(byId(els, 'save-food-amount')?.props.onFocus).toBe(keep.reveal);
  });

  it('keeps Cancel from closing the sheet while the food is saving', () => {
    expect(byId(tree({ busy: true }), 'save-food-cancel')?.props.disabled).toBe(true);
    expect(byId(tree({ busy: true }), 'save-food-cancel')?.props.accessibilityState).toEqual({ disabled: true });
    expect(byId(tree(), 'save-food-cancel')?.props.disabled).toBe(false);
  });
});
