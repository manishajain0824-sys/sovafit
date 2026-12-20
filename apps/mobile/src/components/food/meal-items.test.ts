import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator', Alert: {} }));
vi.mock('react', () => ({ Fragment: 'Fragment', useCallback: (f: unknown) => f, useEffect: () => undefined, useState: (v: unknown) => [v, () => undefined] }));
vi.mock('@/lib/food-items-api', () => ({ FoodCallError: class extends Error {}, deleteMealItem: vi.fn(), fetchMealItems: vi.fn(), updateMealItem: vi.fn() }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75 }));
vi.mock('@/components/ui', () => ({ ErrorText: 'ErrorText' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: {} }));
vi.mock('./food-ui', () => ({ FoodGroup: 'FoodGroup', FoodSectionLabel: 'FoodSectionLabel', FoodSkeleton: 'FoodSkeleton' }));
vi.mock('./meal-item-amount-sheet', () => ({ MealItemAmountSheet: 'MealItemAmountSheet' }));

const { itemAmountLabel } = await import('./meal-items');

describe('itemAmountLabel', () => {
  it('says how much, in which serving, and the grams', () => {
    expect(itemAmountLabel({ quantity: 1.5, servingLabel: '1 cup', grams: 120.4 })).toBe('1.5 × 1 cup · 120 g');
    expect(itemAmountLabel({ quantity: 100, servingLabel: 'g', grams: 100 })).toBe('100 × g · 100 g');
    expect(itemAmountLabel({ quantity: 1, servingLabel: '74 GRM (74 g)', grams: 74 })).toBe('1 × 74 g · 74 g');
  });
});
