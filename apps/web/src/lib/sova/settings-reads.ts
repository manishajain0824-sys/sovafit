import type { SupabaseClient } from '@supabase/supabase-js';
import { tempGoalOf, weekPlanRecordOf, type Database, type SettingsFacts } from '@caltracker/shared';
import type { SettingsReads } from './settings';
import type { WorkoutReads } from './workout';

// What Sova's settings cards read in the browser, with the coach's own sign-in: one client's calories, lowest calories,
// week plans, temporary goals, workout days and running meal plan. For the card only, never for the model. The database
// refuses a client who switched the assistant off.

type Row = {
  today: string;
  target: { calories: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null; min_calories: number | null } | null;
  plans: Parameters<typeof weekPlanRecordOf>[0][];
  temps: Omit<Parameters<typeof tempGoalOf>[0], 'label'>[];
  training: string[];
  meal: { name: string; average: number | null } | null;
  mark: string;
};
const num = (v: number | string | null): number | null => (v === null ? null : Number(v));
const readable = <T>(x: T | null): T => {
  // A plan that can't be read would make the card's numbers wrong: no card.
  if (x === null) throw new Error('settings');
  return x;
};

export function supabaseSettingsReads(supabase: SupabaseClient<Database>, workspaceId: string, workouts: Pick<WorkoutReads, 'lastTrained'>): SettingsReads {
  return {
    lastTrained: () => workouts.lastTrained(),
    async facts(clientId): Promise<SettingsFacts> {
      const { data, error } = await supabase.rpc('assistant_settings_client', { p_workspace: workspaceId, p_client: clientId }, { get: true });
      if (error) throw new Error('settings');
      const r = data as unknown as Row;
      const t = r.target;
      return {
        today: r.today,
        target: t && { calories: num(t.calories), protein: num(t.protein_g), carbs: num(t.carbs_g), fat: num(t.fat_g) },
        minCalories: t ? num(t.min_calories) : null,
        plans: r.plans.map((p) => readable(weekPlanRecordOf(p))),
        temps: r.temps.map((g) => readable(tempGoalOf({ ...g, label: null }))),
        trainingDays: r.training,
        meal: r.meal && r.meal.average !== null ? { name: r.meal.name, average: Number(r.meal.average) } : null,
        mark: r.mark,
      };
    },
  };
}
