import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ mealKcalPill: 'x', palette: {}, pressedOpacity: 0.75, radius: {}, space: {}, tileFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('./meal-type-icon', () => ({ MealTypeIcon: 'MealTypeIcon', PlusMark: 'PlusMark' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));

const { mealFoodLines } = await import('./meals-card');

describe('mealFoodLines', () => {
  it('lists up to two foods as they are', () => {
    expect(mealFoodLines([])).toEqual([]);
    expect(mealFoodLines(['Oats'])).toEqual(['Oats']);
    expect(mealFoodLines(['Oats', 'Tea'])).toEqual(['Oats', 'Tea']);
  });
  it('shows the first food and "+N more" past two', () => {
    expect(mealFoodLines(['Oats', 'Tea', 'Egg'])).toEqual(['Oats', '+2 more']);
    expect(mealFoodLines(['a', 'b', 'c', 'd'])).toEqual(['a', '+3 more']);
  });
});
