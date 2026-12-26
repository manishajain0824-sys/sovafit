import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path', Svg: 'Svg' }));
vi.mock('@/theme/theme', () => ({ palette: { text2: 'c1', line: 'c2', fill: 'c3', error: 'c4', text: 'c5', ink: 'c6' }, mealIconTile: 't', pressedOpacity: 0.75, radius: { pill: 99 }, space: { 2: 8, 3: 12 }, tileFill: 'f' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ lift: () => null }) }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('./food-ui', () => ({ FoodSmallPlusButton: 'Plus' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));
vi.mock('./meal-type-icon', () => ({ MealTypeIcon: 'MealTypeIcon' }));
vi.mock('./tab-icons', () => ({ ThinChevron: 'ThinChevron' }));
vi.mock('./more-nutrients', () => ({ MoreNutrients: 'MoreNutrients' }));
vi.mock('@/lib/food-logic', () => ({ nutrientsOfMeals: () => 'sum' }));

const { MealRow } = await import('./meals-card');

type El = { type: unknown; props: { testID?: string; size?: number; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

const meal = { id: 'm1', name: 'Apple', macros: { calories: 80 }, pending: null } as never;
const row = (meals: unknown[], expanded = false) =>
  walk(MealRow({ group: { type: 'Lunch', meals, calories: 80 } as never, onOpen: () => undefined, onAdd: () => undefined, planChip: null, expanded, onToggle: () => undefined }));

describe('Lunch row arrow', () => {
  it('draws a real 14 pt chevron when the meal has entries (not a text glyph)', () => {
    const t = row([meal]);
    expect(t.filter((e) => e.type === 'ThinChevron').map((e) => e.props.size)).toEqual([14]);
    expect(JSON.stringify(t.map((e) => e.props.children))).not.toContain('›');
  });
  it('shows More nutrients only while the row is open', () => {
    expect(row([meal]).some((e) => e.type === 'MoreNutrients')).toBe(false);
    expect(row([meal], true).find((e) => e.type === 'MoreNutrients')?.props).toMatchObject({ of: 'foods', testID: 'food-nutrients-lunch' });
  });
  it('keeps the same slot but draws nothing when nothing is logged', () => {
    const t = row([]);
    expect(t.some((e) => e.props.testID === 'food-chevron-lunch')).toBe(true);
    expect(t.some((e) => e.type === 'ThinChevron')).toBe(false);
  });
});
