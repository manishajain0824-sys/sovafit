import type { SupabaseClient } from '@supabase/supabase-js';
import { foodIngredients, MEAL_PLAN_SLOTS, type Database, type MealIngredient, type MealSource } from '@caltracker/shared';
import type { MealReads } from './meal';
import type { WorkoutReads } from './workout';

// What the meal plan skill reads in the browser, with the coach's own sign-in: the coach's own recipes, plain foods by
// name, and for the cards only (never for the model) each chosen client's lowest calories, food notes and meal plans.
// The database refuses a client who switched the assistant off.

type Row<F extends keyof Database['public']['Functions']> = Database['public']['Functions'][F]['Returns'] extends (infer R)[] ? R : never;

const ingredientsOf = (v: unknown): MealIngredient[] | null =>
  Array.isArray(v) ? v.map((i: { name?: unknown; packaged?: unknown }) => ({ name: typeof i.name === 'string' ? i.name : '', packaged: i.packaged !== false })) : null;

const recipeSource = (r: Row<'assistant_meal_recipes'>): MealSource => ({
  kind: 'recipe',
  id: r.recipe_id,
  versionId: r.version_id,
  name: r.name,
  serving: '1 serving',
  kcal: r.kcal,
  protein: r.protein_g,
  carbs: r.carbs_g,
  fat: r.fat_g,
  slots: MEAL_PLAN_SLOTS.filter((s) => r.categories.includes(s.toLowerCase())),
  ingredients: ingredientsOf(r.ingredients),
});
const foodSource = (f: Row<'assistant_meal_foods'>): MealSource => ({
  kind: 'food',
  id: f.food_id,
  versionId: f.version_id,
  name: f.name,
  serving: f.serving_label,
  kcal: f.kcal,
  protein: f.protein_g,
  carbs: f.carbs_g,
  fat: f.fat_g,
  slots: [],
  ingredients: foodIngredients(f.name, f.own),
});

type RunRow = { assignment_id: string; plan_id: string; name: string; starts_on: string; ends_on: string };

export function supabaseMealReads(supabase: SupabaseClient<Database>, workspaceId: string, workouts: Pick<WorkoutReads, 'lastTrained'>): MealReads {
  return {
    lastTrained: () => workouts.lastTrained(),
    async recipes() {
      const { data, error } = await supabase.rpc('assistant_meal_recipes', { p_workspace: workspaceId }, { get: true });
      if (error) throw new Error('recipes');
      return data.map(recipeSource);
    },
    async foods(names) {
      if (names.length === 0) return [];
      const { data, error } = await supabase.rpc('assistant_meal_foods', { p_workspace: workspaceId, p_names: names.slice(0, 8).map((n) => n.slice(0, 60)) }, { get: true });
      if (error) throw new Error('foods');
      return data.map((f) => ({ asked: f.asked, source: foodSource(f) }));
    },
    async clients(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await supabase.rpc('assistant_meal_clients', { p_workspace: workspaceId, p_clients: [...ids] }, { get: true });
      if (error) throw new Error('clients');
      return data.map((c) => ({
        clientId: c.client_id,
        minCalories: c.min_calories,
        notes: { diet: c.diet, cannotEat: c.cannot_eat, leaveOut: c.leave_out, own: c.cannot_eat_own, leaveOutOwn: c.leave_out_own },
        runs: (c.runs as RunRow[]).map((r) => ({ assignmentId: r.assignment_id, planId: r.plan_id, name: r.name, startsOn: r.starts_on, endsOn: r.ends_on })),
        mark: c.mark,
      }));
    },
  };
}
