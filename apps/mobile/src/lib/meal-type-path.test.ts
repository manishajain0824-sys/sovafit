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

const { MEAL_COLUMNS, toMealRecord } = await import('./food-api');
const { toHistoryMeal } = await import('./coach-meals-map');
const { historyOf, mealsToCopy, nutrientsOfMeals } = await import('./food-logic');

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

describe('the five label numbers through the phone', () => {
  const typed = { sugar_g: 18, added_sugar_g: 6, fiber_g: null, sat_fat_g: 2, sodium_mg: 480 };
  const food = (over: Record<string, unknown>) => ({ name: 'Oats', position: 0, kcal: 100, sugar_g: null, added_sugar_g: null, fiber_g: null, sat_fat_g: null, sodium_mg: null, ...over });

  it('asks for every number twice: on the meal and on its foods', () => {
    const foods = /meal_items\(([^)]*)\)/.exec(MEAL_COLUMNS);
    const own = MEAL_COLUMNS.replace(foods?.[0] ?? '', '').split(', ');
    for (const c of Object.keys(typed)) {
      expect(own).toContain(c);
      expect(foods?.[1]?.split(', ')).toContain(c);
    }
  });
  it('a typed meal shows its own numbers; what nobody typed stays unknown', () => {
    const s = nutrientsOfMeals([toMealRecord(row({ ...typed, meal_items: [] }))]);
    expect(s.values).toEqual({ sugar: 18, addedSugar: 6, fiber: null, satFat: 2, sodium: 480 });
  });
  it('a meal of foods adds the foods and notices the one that misses a number, which the saved total hides', () => {
    const m = toMealRecord(row({ sugar_g: 5, meal_items: [food({ sugar_g: 5, fiber_g: 0 }), food({ position: 1, fiber_g: 2 })] }));
    const s = nutrientsOfMeals([m]);
    expect(s.values).toMatchObject({ sugar: 5, fiber: 2, sodium: null });
    expect(s.partial).toMatchObject({ sugar: true, fiber: false, sodium: false });
  });
  it('a meal still being sent counts what was typed; an old cached copy without the numbers is unknown', () => {
    const old = toMealRecord(row({ ...typed, meal_items: [] }));
    delete old.nutrients; // such a copy has neither field
    delete old.label;
    const s = nutrientsOfMeals([{ ...old, label: { sugar: 3 } }, old]);
    expect(s.values.sugar).toBe(3);
    expect(s.partial.sugar).toBe(true);
  });
});
