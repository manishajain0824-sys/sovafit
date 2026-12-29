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
  it('says "×" only before a serving that starts with a number', () => {
    expect(itemAmountLabel({ quantity: 1, servingLabel: 'bar (40 g)', grams: 40 })).toBe('1 bar (40 g)');
    expect(itemAmountLabel({ quantity: 2, servingLabel: 'bar (40 g)', grams: 80 })).toBe('2 bar (40 g)');
    expect(itemAmountLabel({ quantity: 1, servingLabel: 'medium', grams: 118 })).toBe('1 medium · 118 g');
    expect(itemAmountLabel({ quantity: 1.25, servingLabel: '1 bar (40 g)', grams: 50 })).toBe('1.25 × 1 bar (40 g)');
  });
  it('says how much, in which serving, and the grams', () => {
    expect(itemAmountLabel({ quantity: 1.5, servingLabel: '1 cup', grams: 120.4 })).toBe('1.5 × 1 cup · 120 g');
    expect(itemAmountLabel({ quantity: 1, servingLabel: '74 GRM (74 g)', grams: 74 })).toBe('1 × 74 g · 74 g');
  });

  it('says a food measured in grams once', () => {
    expect(itemAmountLabel({ quantity: 200, servingLabel: 'g', grams: 200 })).toBe('200 g');
    expect(itemAmountLabel({ quantity: 62.5, servingLabel: 'g', grams: 62.5 })).toBe('62.5 g');
    expect(itemAmountLabel({ quantity: 200, servingLabel: ' G ', grams: 200 })).toBe('200 g');
    expect(itemAmountLabel({ quantity: 200, servingLabel: 'grams', grams: 200 })).toBe('200 g');
  });

  it('keeps every other serving as it was, also one that only contains grams', () => {
    expect(itemAmountLabel({ quantity: 2, servingLabel: '100 g', grams: 200 })).toBe('2 × 100 g · 200 g');
    expect(itemAmountLabel({ quantity: 2, servingLabel: '1 cup (120 g)', grams: 200 })).toBe('2 × 1 cup (120 g) · 200 g');
    expect(itemAmountLabel({ quantity: 200, servingLabel: 'ml', grams: 200 })).toBe('200 ml · 200 g');
  });

  it('does not repeat grams a serving already names', () => {
    expect(itemAmountLabel({ quantity: 1, servingLabel: '1 pouch (26g) (26 g)', grams: 26 })).toBe('1 × 1 pouch (26g)');
    expect(itemAmountLabel({ quantity: 1, servingLabel: '1 cup (120 g)', grams: 120 })).toBe('1 × 1 cup (120 g)');
    expect(itemAmountLabel({ quantity: 2, servingLabel: '1 pouch (26g) (26 g)', grams: 52 })).toBe('2 × 1 pouch (26g)');
  });
});
