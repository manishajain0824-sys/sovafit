import { describe, expect, it, vi } from 'vitest';

// The whole way of an edit whose label numbers stop fitting: database row > the meal as read > the question > what is sent.
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { addEventListener: vi.fn() } }));
vi.mock('./supabase', () => ({}));
vi.mock('./access', () => ({}));
vi.mock('./access-check', () => ({}));
vi.mock('./coach-meals-api', () => ({}));
vi.mock('./outbox', () => ({}));
vi.mock('./outbox-files', () => ({}));

const { toMealRecord } = await import('./food-api');
const { labelFitQuestion } = await import('./label-fit');
const { buildSaveOp, minutesOf } = await import('./food-logic');
const { mealFields } = await import('./food-send');

const eatenAt = new Date(2026, 11, 22, 12, 0).toISOString();
const row = {
  id: 'm1', workspace_id: 'ws', eaten_at: eatenAt, eaten_on: '2026-12-22', name: 'Bar', note: '', calories: 200, protein_g: null, carbs_g: 20, fat_g: null,
  photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, coach_meal_id: null, meal_type: 'lunch',
  sugar_g: 12, added_sugar_g: null, fiber_g: 3, sat_fat_g: null, sodium_mg: null, meal_items: [],
};
const ids = { opId: 'op', mealId: 'x', userId: 'me', workspaceId: 'ws', now: eatenAt };
const macros = { calories: 200, protein: null, carbs: 8, fat: null };

describe('a typed meal read from the server, then edited to fewer carbs than sugars', () => {
  it('asks, and "Save without it" clears that number in the database and keeps the rest', () => {
    const before = toMealRecord(row);
    const q = labelFitQuestion(before.label, macros);
    expect(q?.text).toBe('Total sugars (12 g) is more than carbs (8 g). Save without total sugars?');
    if (!q) throw new Error('a question was expected');
    const op = buildSaveOp(before, { day: '2026-12-22', minutes: minutesOf(eatenAt), name: 'Bar', note: '', macros, label: q.keep }, { kind: 'keep' }, ids);
    const sent = mealFields(op);
    expect(sent).toMatchObject({ carbs_g: 8, sugar_g: null, fiber_g: 3 });
    expect('added_sugar_g' in sent).toBe(false);
  });
  it('a meal of foods has no numbers of its own: nothing asked, none sent', () => {
    const before = toMealRecord({ ...row, meal_items: [{ name: 'Oats', position: 0, kcal: 200, sugar_g: 12 }] });
    expect(before.label).toBeUndefined();
    const op = buildSaveOp(before, { day: '2026-12-22', minutes: minutesOf(eatenAt), name: 'Bar', note: '', macros }, { kind: 'keep' }, ids);
    expect('sugar_g' in mealFields(op)).toBe(false);
  });
});
