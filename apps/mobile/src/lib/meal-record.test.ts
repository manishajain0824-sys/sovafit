import { describe, expect, it } from 'vitest';

import { toMealRecord } from './meal-record';

const row = {
  id: 'm1', workspace_id: 'w', eaten_at: '2026-12-19T08:00:00Z', eaten_on: '2026-12-19', name: null, note: '',
  calories: 129, protein_g: 5, carbs_g: 20, fat_g: 2, photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, coach_meal_id: null,
};

describe('toMealRecord', () => {
  it('keeps the food names in position order, trimmed, and marks the meal as having foods', () => {
    const r = toMealRecord({ ...row, meal_items: [{ name: ' Dal ', position: 2 }, { name: 'Rice', position: 1 }] });
    expect(r.foodNames).toEqual(['Rice', 'Dal']);
    expect(r.hasItems).toBe(true);
  });
  it('a meal with an empty list of foods has none', () => {
    const r = toMealRecord({ ...row, meal_items: [] });
    expect(r.hasItems).toBe(false);
    expect(r.foodNames).toEqual([]);
  });
  it('a row read without its foods leaves both fields out (unknown, not empty)', () => {
    const r = toMealRecord(row);
    expect('hasItems' in r).toBe(false);
    expect('foodNames' in r).toBe(false);
    expect(r.macros).toEqual({ calories: 129, protein: 5, carbs: 20, fat: 2 });
  });
});
