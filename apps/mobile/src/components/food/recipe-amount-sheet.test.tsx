import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeItem } from '../../lib/recipes-logic';

// "Log a different amount" on the recipe page: the amount picker the page used to show in place (half steps or typed),
// with the numbers for that amount. Called as a function (no renderer).
let slots: unknown[] = [];
let slot = 0;
let fontScale = 1;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (v: unknown) => {
    const n = slot++;
    if (n >= slots.length) slots.push(v);
    return [slots[n], (to: unknown) => void (slots[n] = to)];
  },
}));
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios', isPad: false }, useWindowDimensions: () => ({ fontScale, width: 390 }), Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View',
}));
vi.mock('./food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }), foodText: { muted: {}, heading: {} } }));
vi.mock('./shopping-parts', () => ({ useKeyboardHeight: () => 0 }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/recipes-logic', () => import('../../lib/recipes-logic'));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({}) }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card' }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, palette: {}, pressedOpacity: 0.7 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/painter-style', () => ({ accentWashImage: () => 'wash' }));

const { RecipeAmountSheet } = await import('./recipe-amount-sheet');

type El = { type: unknown; props: Record<string, unknown> & { testID?: string; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') walk((el.type as (p: unknown) => unknown)(el.props), out);
    else {
      out.push(el);
      walk(el.props.children, out);
    }
  }
  return out;
};
const text = (n: unknown): string =>
  Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : n && typeof n === 'object' && 'props' in n ? text((n as El).props.children) : '';

const recipe = { name: 'Banana toast', gramsPerServing: 164, perServing: { kcal: 284, protein: 9, carbs: 45, fat: 8, fiber: 5 } } as RecipeItem;
const logged: number[] = [];
const sheet = () => {
  slot = 0;
  return walk(RecipeAmountSheet({ visible: true, recipe, onClose: () => undefined, onDismiss: () => undefined, onLog: (n) => void logged.push(n) }));
};
const find = (id: string) => sheet().find((e) => e.props.testID === id)!;
const words = (id: string) => text(find(id)).replace(/\u00A0/g, ' ');
const press = (id: string) => (find(id).props as unknown as { onPress: () => void }).onPress();
const type = (to: string) => (find('recipe-servings').props as unknown as { onChangeText: (t: string) => void }).onChangeText(to);
const button = () => find('recipe-log-amount').props as unknown as { title: string; disabled: boolean };

describe('the recipe page amount picker', () => {
  beforeEach(() => {
    slots = [];
    fontScale = 1;
    logged.length = 0;
  });

  it('opens at 1 serving, with what 1 serving weighs and its numbers', () => {
    expect(words('recipe-amount-serving-line')).toBe('1 serving is 164 g');
    expect(find('recipe-servings').props.value).toBe('1');
    expect(words('recipe-amount-kcal')).toBe('284 kcal');
    expect(words('recipe-amount-macros')).toBe('Protein 9 g · Carbs 45 g · Fat 8 g');
    expect(button().title).toBe('Log 1 serving');
  });

  it('+ and − move by half a serving, and the numbers and button follow', () => {
    press('recipe-more');
    expect(find('recipe-servings').props.value).toBe('1.5');
    expect(words('recipe-amount-kcal')).toBe('426 kcal');
    expect(button().title).toBe('Log 1.5 servings');
    press('recipe-less');
    press('recipe-less');
    expect(find('recipe-servings').props.value).toBe('0.5');
    press('recipe-log-amount');
    expect(logged).toEqual([0.5]);
  });

  it('a typed amount is logged as typed; the box selects its number on a tap', () => {
    type('2.25');
    expect(find('recipe-servings').props.selectTextOnFocus).toBe(true);
    expect(find('recipe-servings').props.value).toBe('2.25');
    press('recipe-log-amount');
    expect(logged).toEqual([2.25]);
  });

  it('nothing readable in the box: dashes, and nothing can be logged', () => {
    type('');
    expect(words('recipe-amount-kcal')).toBe('— kcal');
    expect(button()).toMatchObject({ title: 'Log servings', disabled: true });
    press('recipe-log-amount');
    expect(logged).toEqual([]);
  });

  it('the Log button is asked to stay on one line', () => {
    expect((find('recipe-log-amount').props as unknown as { oneLine?: boolean }).oneLine).toBe(true);
  });

  it('at large text the words sit over the stepper, and the sheet scrolls', () => {
    fontScale = 2;
    const row = find('recipe-servings-card').props.style;
    expect(Object.assign({}, ...[row].flat(3).filter(Boolean) as object[])).toMatchObject({ flexDirection: 'column' });
    expect(sheet().some((e) => e.type === 'ScrollView')).toBe(true);
  });
});
