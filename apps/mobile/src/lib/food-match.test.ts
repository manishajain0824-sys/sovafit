import { describe, expect, it } from 'vitest';
import type { LoggableFood } from '@caltracker/shared';
import { matchingRecentFoods } from './food-logic';

const food = (name: string, brand: string | null = null): LoggableFood => ({
  versionId: name,
  source: 'usda',
  attribution: null,
  foodId: null,
  snapshot: { name, brand, source: 'usda', per100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, satFat: 0, sodium: 0, micros: {} }, servings: [] },
});
const foods = [food('Bananas, raw'), food('Yogurt, Greek', 'Chobani'), food('Rice')];

describe('matchingRecentFoods', () => {
  it('finds a simple name', () => {
    expect(matchingRecentFoods(foods, 'banana').map((f) => f.snapshot.name)).toEqual(['Bananas, raw']);
  });
  it('needs every word, in any order, matching word starts (name or brand)', () => {
    expect(matchingRecentFoods(foods, 'greek yog')).toHaveLength(1);
    expect(matchingRecentFoods(foods, 'chobani greek')).toHaveLength(1);
    expect(matchingRecentFoods(foods, 'greek rice')).toHaveLength(0);
    expect(matchingRecentFoods(foods, 'nana')).toHaveLength(0);
  });
  it('is empty for blank input and capped', () => {
    expect(matchingRecentFoods(foods, '  ')).toEqual([]);
    expect(matchingRecentFoods(Array.from({ length: 9 }, (_, i) => food(`Banana ${i}`)), 'banana')).toHaveLength(5);
  });
});
