import { describe, expect, it, vi } from 'vitest';
import type { LoggableFood, LoggedItem, MealSearchItem } from '@caltracker/shared';
import type { MealBoxAt } from '../../lib/serving-sheet';

// Called as functions (no renderer): React Native's primitives are plain tags; `typed` stands for what is in the box.
let typed: string | null = null;
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useMemo: (f: () => unknown) => f(),
  useState: (v: unknown) => {
    const start = typeof v === 'function' ? (v as () => unknown)() : v;
    return [typed !== null && typeof start === 'string' && /^[\d.]+$/.test(start) ? typed : start, () => undefined];
  },
}));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 }, Platform: { OS: 'ios' }, KeyboardAvoidingView: 'KeyboardAvoidingView', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('@/components/ui', () => ({ Button: 'Button', ErrorText: 'ErrorText' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/components/ui/nav-buttons', () => ({ CloseButton: 'CloseButton' }));
vi.mock('@/lib/serving-sheet', () => import('../../lib/serving-sheet'));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, contentMaxWidth: 600, sheetFill: 'x' }));
vi.mock('./amount-picker', () => ({ AmountPicker: 'AmountPicker', AmountStepper: 'AmountStepper' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { overline: {}, muted: {} } }));
vi.mock('./food-ui', () => ({ FoodChip: 'FoodChip', FoodGroup: 'FoodGroup', FoodHero: 'FoodHero', FoodSkeleton: 'FoodSkeleton' }));

const { ServingSheet } = await import('./serving-sheet');
const { loggedMealBox, pastMealBox } = await import('../../lib/serving-sheet');

type P = { accessibilityLabel?: string; testID?: string; title?: string; disabled?: boolean; selected?: boolean; onPress?: () => void; children?: unknown };
type El = { type: unknown; props: P };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') return walk((el.type as (p: P) => unknown)(el.props), out);
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};
const words = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => [e.props.children].flat().join(''));
const by = (els: El[], id: string) => els.find((e) => e.props.testID === id);

const yogurt = {
  versionId: 'vy', source: 'custom', attribution: null, foodId: 'fy',
  snapshot: { name: 'Greek yogurt', brand: 'Amul', source: 'custom', per100g: { kcal: 60, protein: 10, carbs: 4, fat: 0.4, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [{ label: '1 cup', grams: 170 }] },
  last: { servingLabel: '1 cup', quantity: 1 },
} as unknown as LoggableFood;
const item = (o: Partial<LoggedItem>): LoggedItem => ({ id: 'i', versionId: 'v', mealId: 'm1', position: 0, foodId: 'f', name: 'Rice', servingLabel: 'g', quantity: 200, kcal: 243, protein: 4.8, carbs: 53.3, fat: 0.4, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', mealType: 'lunch', ...o });
const kadhi = item({ id: 'k', versionId: 'vk', name: 'Kadhi', kcal: 168 });
const rice = item({ position: 1 });
const card = { hideKey: 'k1', lastLoggedAt: '2026-12-23T13:05:00Z', mealId: 'm1', slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [kadhi, rice], contents: 'Kadhi, Rice', kcal: 411 };
const typedMeal: MealSearchItem = { key: 'k', source: 'own', name: 'Cafe lunch', unnamed: false, macros: { calories: 411, protein: 10, carbs: 66, fat: 11 }, coachMealId: null, count: 1, lastEatenAt: '2026-12-23T13:00:00Z', lastEatenOn: '2026-12-23', lastMealId: 'm1', lastMealType: 'lunch' };

const wholeBox = pastMealBox(card, '2026-12-24', { id: 'm1', eatenOn: '2026-12-23', eatenAt: card.eatenAt, name: null, macros: { calories: 411, protein: null, carbs: null, fat: null }, hasPhoto: false, coachMealId: null })!;

const open = (target: Parameters<typeof ServingSheet>[0]['target'], o: { busy?: boolean; error?: string } = {}) => {
  const on = { onAddFood: vi.fn(), onAddMeal: vi.fn<(at: MealBoxAt) => void>(), onRetry: vi.fn(), onOneByOne: vi.fn(), onClose: vi.fn() };
  return { on, els: walk(ServingSheet({ target, mealWord: 'Breakfast', dayWord: 'Today', busy: o.busy ?? false, error: o.error ?? null, ...on })) };
};
const foodTarget = (food: LoggableFood | null, loadError: string | null = null) => ({ kind: 'food' as const, key: 'y', name: 'Greek yogurt', food, loadError });

describe('ServingSheet: a food', () => {
  it('starts at the last serving and amount, and adds exactly that', () => {
    typed = null;
    const { on, els } = open(foodTarget(yogurt));
    expect([by(els, 'serving-sheet-kcal')!.props.children].flat().join('')).toBe('102 kcal');
    const add = by(els, 'serving-sheet-add')!;
    expect(add.props.title).toBe('Add to Breakfast');
    expect(on.onAddFood).not.toHaveBeenCalled();
    add.props.onPress!();
    expect(on.onAddFood).toHaveBeenCalledExactlyOnceWith({ versionId: 'vy', servingLabel: '1 cup', quantity: 1 });
  });
  it('the numbers follow the amount; nothing typed and too much cannot be added', () => {
    typed = '2';
    expect(words(open(foodTarget(yogurt)).els)).toContain('204 kcal');
    typed = '';
    expect(by(open(foodTarget(yogurt)).els, 'serving-sheet-add')!.props.disabled).toBe(true);
    typed = '200';
    expect(by(open(foodTarget(yogurt)).els, 'serving-sheet-add')!.props.disabled).toBe(true);
    typed = null;
  });
  it('while the food loads nothing can be added; a failed load offers Try again', () => {
    const loading = open(foodTarget(null)).els;
    expect(by(loading, 'serving-sheet-loading')).toBeDefined();
    expect(by(loading, 'serving-sheet-add')!.props.disabled).toBe(true);
    const failed = open(foodTarget(null, 'Could not open it.'));
    by(failed.els, 'serving-sheet-retry')!.props.onPress!();
    expect(failed.on.onRetry).toHaveBeenCalled();
  });
});

describe('ServingSheet: a meal', () => {
  it('starts at 1 serving, lists the foods and adds them all', () => {
    typed = null;
    const { on, els } = open({ kind: 'meal', box: wholeBox });
    expect(words(els)).toEqual(expect.arrayContaining(['411 kcal', 'for 1 serving · Adding to Breakfast · Today', 'Kadhi', 'Rice']));
    expect(['0.5', '1', '2'].map((t) => by(els, `servings-${t}`)!.props.selected)).toEqual([false, true, false]);
    const add = by(els, 'serving-sheet-add')!;
    expect(add.props.title).toBe('Add 2 foods to Breakfast');
    add.props.onPress!();
    expect(on.onAddMeal.mock.calls[0]?.[0].foods).toHaveLength(2);
  });
  it('2 servings doubles the kcal and every food', () => {
    typed = '2';
    const { on, els } = open({ kind: 'meal', box: wholeBox });
    expect(words(els)).toContain('822 kcal');
    by(els, 'serving-sheet-add')!.props.onPress!();
    expect(on.onAddMeal.mock.calls[0]?.[0].foods.map((f) => f.quantity)).toEqual([400, 400]);
    typed = null;
  });
  it('"Choose foods one by one" shows only for a meal with a card', () => {
    const { on, els } = open({ kind: 'meal', box: wholeBox });
    by(els, 'serving-sheet-one-by-one')!.props.onPress!();
    expect(on.onOneByOne).toHaveBeenCalled();
    const plain = open({ kind: 'meal', box: loggedMealBox(typedMeal, 'Cafe lunch', [], '2026-12-24') }).els;
    expect(by(plain, 'serving-sheet-one-by-one')).toBeUndefined();
    expect(by(plain, 'serving-sheet-add')!.props.title).toBe('Add to Breakfast');
  });
  it('while adding, "Choose foods one by one" does nothing', () => {
    expect(by(open({ kind: 'meal', box: wholeBox }, { busy: true }).els, 'serving-sheet-one-by-one')!.props.disabled).toBe(true);
    expect(by(open({ kind: 'meal', box: wholeBox }).els, 'serving-sheet-one-by-one')!.props.disabled).toBe(false);
  });
  it('says the meal and day with its name, for a food too', () => {
    const names = (els: El[]) => els.map((e) => e.props.accessibilityLabel);
    expect(names(open({ kind: 'meal', box: wholeBox }).els)).toContain('Kadhi, Rice. Adding to Breakfast, Today');
    expect(names(open(foodTarget(yogurt)).els)).toContain('Greek yogurt. Adding to Breakfast, Today');
  });
  it('while adding the button waits; an error shows in the sheet', () => {
    const { els } = open({ kind: 'meal', box: wholeBox }, { busy: true, error: 'Not added.' });
    expect(by(els, 'serving-sheet-add')!.props).toMatchObject({ title: 'Adding…', disabled: true });
    expect(by(els, 'serving-sheet-error')!.props.children).toBe('Not added.');
  });
});

describe('a meal last logged at 2 servings', () => {
  it('opens at 2, with the kcal and foods of that log', () => {
    const { on, els } = open({ kind: 'meal', box: { ...wholeBox, servings: 2 } });
    expect(words(els)).toContain('411 kcal');
    expect(words(els)).toContain('for 2 servings · Adding to Breakfast · Today');
    expect(by(els, 'servings-2')!.props.selected).toBe(true);
    by(els, 'serving-sheet-add')!.props.onPress!();
    expect(on.onAddMeal.mock.calls[0]?.[0].foods.map((f) => f.quantity)).toEqual([200, 200]);
  });
});
