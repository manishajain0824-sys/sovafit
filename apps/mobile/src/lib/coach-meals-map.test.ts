import { describe, expect, it } from 'vitest';
import { HISTORY_COLUMNS, toCoachMeal, toHistoryMeal } from './coach-meals-map';

const LABEL_COLUMNS = ['sugar_g', 'added_sugar_g', 'fiber_g', 'sat_fat_g', 'sodium_mg'];
/** The meal's own columns, and those asked of its foods: the same names are in both lists. */
const splitColumns = (columns: string): [string[], string[]] => {
  const foods = /meal_items\(([^)]*)\)/.exec(columns);
  return [columns.replace(foods?.[0] ?? '', '').split(', '), (foods?.[1] ?? '').split(', ')];
};

describe('coach meal rows', () => {
  it('maps a row with a photo', () => {
    expect(
      toCoachMeal({
        id: 'c1', name: 'Protein oats', calories: 450, protein_g: '35.0' as unknown as number, carbs_g: 52, fat_g: null,
        ingredients: '60 g oats', how_to: '', photo_path: 'w/c1-p.webp', photo_thumb_path: 'w/c1-p-thumb.webp',
        photo_width: 1600, photo_height: 1200, updated_at: '2026-11-09T00:00:00Z',
      }),
    ).toEqual({
      id: 'c1', name: 'Protein oats', macros: { calories: 450, protein: 35, carbs: 52, fat: null }, ingredients: '60 g oats', howTo: '',
      photo: { path: 'w/c1-p.webp', thumbPath: 'w/c1-p-thumb.webp', width: 1600, height: 1200 }, updatedAt: '2026-11-09T00:00:00Z',
    });
  });
  it('maps a row without a photo', () => {
    expect(
      toCoachMeal({ id: 'c', name: 'x', calories: null, protein_g: null, carbs_g: null, fat_g: null, ingredients: '', how_to: '', photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, updated_at: 't' }).photo,
    ).toBeNull();
  });
  it('maps a history row', () => {
    expect(
      toHistoryMeal({ id: 'm', eaten_on: '2026-11-08', eaten_at: 't', name: null, calories: 300, protein_g: null, carbs_g: null, fat_g: null, photo_path: 'p', photo_thumb_path: 'pt', coach_meal_id: 'c1' }),
    ).toEqual({ id: 'm', eatenOn: '2026-11-08', eatenAt: 't', name: null, macros: { calories: 300, protein: null, carbs: null, fat: null }, hasPhoto: true, coachMealId: 'c1', thumbPath: 'pt' });
  });
  it('keeps the label numbers of a typed meal (a stored 0 too), and of a meal of foods only the complete sums', () => {
    const row = { id: 'm', eaten_on: '2026-11-08', eaten_at: 't', name: 'Bar', calories: 300, protein_g: null, carbs_g: null, fat_g: null, photo_path: null, photo_thumb_path: null, coach_meal_id: null, sugar_g: 18, added_sugar_g: 0, fiber_g: null, sat_fat_g: null, sodium_mg: 480 };
    expect(toHistoryMeal({ ...row, meal_items: [] }).label).toEqual({ sugar: 18, addedSugar: 0, sodium: 480 });
    expect('label' in toHistoryMeal({ ...row, meal_items: [{ position: 0 }] })).toBe(false);
    // Of foods: only what every food knows (fiber), not the partial sugar.
    expect(toHistoryMeal({ ...row, meal_items: [{ sugar_g: 5, fiber_g: 1 }, { fiber_g: 2 }] }).label).toEqual({ fiber: 3 });
    expect('label' in toHistoryMeal({ ...row, sugar_g: null, added_sugar_g: null, sodium_mg: null, meal_items: [] })).toBe(false);
  });
  it('reads every label column with the history', () => {
    const [own, foods] = splitColumns(HISTORY_COLUMNS);
    for (const c of LABEL_COLUMNS) {
      expect(own).toContain(c);
      expect(foods).toContain(c);
    }
  });
  it('reads when a meal was logged, whatever day it was eaten', () => {
    expect(HISTORY_COLUMNS).toContain('created_at');
    const row = { id: 'm', eaten_on: '2026-12-10', eaten_at: 't', name: null, calories: 300, protein_g: null, carbs_g: null, fat_g: null, photo_path: null, photo_thumb_path: null, coach_meal_id: null };
    expect(toHistoryMeal({ ...row, created_at: '2026-12-24T12:55:00Z' }).loggedAt).toBe('2026-12-24T12:55:00Z');
  });
});
