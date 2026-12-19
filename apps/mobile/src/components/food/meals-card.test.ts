import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ mealKcalPill: 'x', palette: {}, pressedOpacity: 0.75, radius: {}, space: {}, tileFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('./meal-type-icon', () => ({ MealTypeIcon: 'MealTypeIcon', PlusMark: 'PlusMark' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));

const { mealEntries } = await import('./meals-card');

const meal = (id: string, name: string | null, calories: number, pending: 'sending' | 'failed' | null = null) =>
  ({ id, name, macros: { calories }, pending }) as never;

describe('mealEntries', () => {
  it('gives one tappable entry per meal, so a second meal of a type can be opened too', () => {
    const e = mealEntries([meal('a', 'Oats', 300), meal('b', 'Eggs', 200)]);
    expect(e.map((x) => [x.id, x.label, x.calories])).toEqual([['a', 'Oats', 300], ['b', 'Eggs', 200]]);
  });
  it('does not repeat the type for an unnamed entry and carries the save state', () => {
    const e = mealEntries([meal('a', '  ', 100, 'failed'), meal('b', null, 50, 'sending'), meal('c', 'Tea', 5)]);
    expect(e.map((x) => [x.label, x.status])).toEqual([['Meal', 'failed'], ['Meal', 'sending'], ['Tea', null]]);
  });
});
