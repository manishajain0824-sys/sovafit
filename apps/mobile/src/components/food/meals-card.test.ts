import { describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => await orig());
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ mealIconTile: 'x', palette: {}, pressedOpacity: 0.75, radius: {}, space: {}, tileFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/painter-style', () => ({ painterCardStyle: () => ({}) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('./meal-type-icon', () => ({ MealTypeIcon: 'MealTypeIcon', PlusMark: 'PlusMark' }));
vi.mock('./food-ui', () => ({ FoodSmallPlusButton: 'FoodSmallPlusButton' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));
vi.mock('./tab-icons', () => ({ ThinChevron: 'ThinChevron' }));
vi.mock('./more-nutrients', () => ({ MoreNutrients: 'MoreNutrients' }));
vi.mock('@/lib/food-logic', () => ({ nutrientsOfMeals: () => 'sum' }));

const { mealEntries, foodNamesLine, foodLines, entryLines, mealSummary } = await import('./meals-card');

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
  it('names an unnamed meal by its foods', () => {
    const m = { id: 'a', name: null, macros: { calories: 129 }, pending: null, foodNames: ['Protein bar'] } as never;
    expect(mealEntries([m])[0]?.label).toBe('Protein bar');
  });
});

describe('foodNamesLine', () => {
  it('joins foods, folds repeats to ×2 and shortens a long list', () => {
    expect(foodNamesLine(['Banana, raw', 'Banana, raw', 'Oats'])).toBe('Banana, raw ×2, Oats');
    expect(foodNamesLine(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C + 2 more');
    expect(foodNamesLine([])).toBe('');
  });
});

describe('mealSummary', () => {
  it('says nothing logged, the one name, or the first name and how many more', () => {
    expect(mealSummary([])).toBe('Nothing logged yet');
    expect(mealSummary([{ label: 'Breakfast sandwich' }])).toBe('Breakfast sandwich');
    expect(mealSummary([{ label: 'Rice Krispy treat' }, { label: 'Banana' }])).toBe('Rice Krispy treat + 1 more');
  });

  it('an open meal lists one food per line, never a joined paragraph', () => {
    expect(foodLines(['Banana', 'Oats', 'Banana', 'Milk'])).toEqual(['Banana ×2', 'Oats', 'Milk']);
    expect(foodLines([])).toEqual([]);
  });

  it('entryLines: one line per food with its own kcal; falls back to the meal total on the first line', () => {
    expect(entryLines(null, ['Banana', 'Oats'], [105, 150], 255)).toEqual([{ text: 'Banana', kcal: 105 }, { text: 'Oats', kcal: 150 }]);
    expect(entryLines(null, ['Banana', 'Banana'], [105, 105], 210)).toEqual([{ text: 'Banana ×2', kcal: 210 }]);
    expect(entryLines(null, ['Banana', 'Oats'], undefined, 255)).toEqual([{ text: 'Banana', kcal: 255 }, { text: 'Oats', kcal: null }]);
    expect(entryLines('Smoothie', ['Banana'], [105], 300)).toEqual([{ text: 'Smoothie', kcal: 300 }]);
    expect(entryLines(null, [], undefined, 90)).toEqual([{ text: 'Meal', kcal: 90 }]);
  });
});
