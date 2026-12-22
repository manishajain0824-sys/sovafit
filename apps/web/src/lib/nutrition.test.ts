import { describe, expect, it } from 'vitest';
import { heightFromBmi, loadNutritionTab } from './nutrition';

describe('heightFromBmi', () => {
  it('works height out from InBody’s BMI and weight (BMI = kg / m²)', () => {
    // 72.4 kg at BMI 25.65 → 1.68 m
    expect(heightFromBmi(72.4, 25.65)).toBe(168);
  });

  it('is null without both, or with a zero BMI', () => {
    expect(heightFromBmi(null, 25)).toBeNull();
    expect(heightFromBmi(70, null)).toBeNull();
    expect(heightFromBmi(70, 0)).toBeNull();
  });
});

describe('loadNutritionTab', () => {
  // A chainable stub: every builder method returns itself, and awaiting it gives the table's result.
  const stub = (results: Record<string, { data: unknown; error: { message: string } | null }>) => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'limit', 'in', 'gte', 'lte', 'or', 'is']) q[m] = () => q;
      q.maybeSingle = () => Promise.resolve(results[table]);
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(results[table]).then(ok);
      return q;
    },
  });

  it('fails loudly when the client time zone cannot be read, instead of guessing the week', async () => {
    const db = stub({
      nutrition_targets: { data: null, error: null },
      nutrition_goal_changes: { data: [], error: null },
      nutrition_week_plans: { data: [], error: null },
      nutrition_feedback_wording: { data: null, error: null },
      automation_settings: { data: [], error: null },
      profiles: { data: null, error: { message: 'boom' } },
      workouts: { data: [], error: null },
      client_food_notes: { data: null, error: null },
    });
    await expect(loadNutritionTab(db as never, 'w', 'c')).rejects.toThrow("Could not load the client's time zone: boom");
  });

  it('a failed food notes read only marks the notes card as failed; the rest of the tab still loads', async () => {
    const db = stub({
      nutrition_targets: { data: null, error: null },
      nutrition_goal_changes: { data: [], error: null },
      nutrition_week_plans: { data: [], error: null },
      nutrition_feedback_wording: { data: null, error: null },
      automation_settings: { data: [], error: null },
      profiles: { data: null, error: null },
      workouts: { data: [], error: null },
      client_food_notes: { data: null, error: { message: 'boom' } },
      client_energy_settings: { data: null, error: null },
      client_meal_plans: { data: null, error: null },
    });
    const data = await loadNutritionTab(db as never, 'w', 'c');
    expect(data.foodNotes).toBeNull();
    expect(data.foodNotesError).toBe(true);
  });
});
