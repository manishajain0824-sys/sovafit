import { describe, expect, it, vi } from 'vitest';
import { mealGroups } from '@caltracker/shared';

// The real path of a stored meal type on the phone: database row > MealRecord > Food tab groups / copy lists.
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { addEventListener: vi.fn() } }));
vi.mock('./supabase', () => ({}));
vi.mock('./access', () => ({}));
vi.mock('./access-check', () => ({}));
vi.mock('./coach-meals-api', () => ({}));
vi.mock('./outbox', () => ({}));
vi.mock('./outbox-files', () => ({}));
vi.mock('./food-send', () => ({}));

const { toMealRecord } = await import('./food-api');
const { toHistoryMeal } = await import('./coach-meals-map');
const { historyOf, mealsToCopy } = await import('./food-logic');

const at = (day: number, h: number) => new Date(2026, 11, day, h, 0).toISOString();
const row = (over: Record<string, unknown> = {}) => ({
  id: 'm1', workspace_id: 'ws', eaten_at: at(22, 16), eaten_on: '2026-12-22', name: 'Rice bowl', note: '', calories: 600, protein_g: null, carbs_g: null, fat_g: null,
  photo_path: null, photo_thumb_path: null, photo_width: null, photo_height: null, coach_meal_id: null, meal_type: null, ...over,
});

describe('stored meal type through the phone', () => {
  it('a dinner logged at 16:00 lands in Dinner on the Food tab', () => {
    const groups = mealGroups([toMealRecord(row({ meal_type: 'dinner' }))]);
    expect(groups.find((g) => g.type === 'Dinner')?.meals).toHaveLength(1);
    expect(groups.find((g) => g.type === 'Snack')?.meals).toHaveLength(0);
  });
  it('a row without the field (old cache, queued meal) falls back to the time: Snack at 16:00', () => {
    const rec = toMealRecord(row());
    delete (rec as { mealType?: unknown }).mealType; // a copy cached before the field, or a meal queued by an older app
    expect(mealGroups([rec]).find((g) => g.type === 'Snack')?.meals).toHaveLength(1);
  });
  it('a null or unknown stored type also falls back to the time', () => {
    expect(mealGroups([toMealRecord(row({ meal_type: null }))]).find((g) => g.type === 'Snack')?.meals).toHaveLength(1);
    expect(mealGroups([toMealRecord(row({ meal_type: 'brunch' }))]).find((g) => g.type === 'Snack')?.meals).toHaveLength(1);
  });
  it('copy yesterday’s dinner offers a dinner eaten at 16:00, and not a snack-time lunch', () => {
    const dinner = toHistoryMeal(row({ id: 'd', eaten_on: '2026-12-21', eaten_at: at(21, 16), meal_type: 'dinner' }));
    const lunchAt16 = toHistoryMeal(row({ id: 'l', eaten_on: '2026-12-21', eaten_at: at(21, 16), meal_type: 'lunch' }));
    const oldSnack = toHistoryMeal(row({ id: 's', eaten_on: '2026-12-21', eaten_at: at(21, 16) }));
    expect(mealsToCopy([dinner, lunchAt16, oldSnack], { day: '2026-12-22', minutes: 19 * 60 })).toEqual([dinner]);
    expect(mealsToCopy([dinner, lunchAt16, oldSnack], { day: '2026-12-22', minutes: 15 * 60 + 30 }).map((m) => m.id)).toEqual(['s']);
  });
  it('historyOf (log again, search) keeps the stored type', () => {
    expect(historyOf(toMealRecord(row({ meal_type: 'dinner' }))).mealType).toBe('dinner');
  });
});
