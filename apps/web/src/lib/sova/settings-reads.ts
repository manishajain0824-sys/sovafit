import type { SupabaseClient } from '@supabase/supabase-js';
import { tempGoalOf, weekPlanRecordOf, type Database, type SettingsFacts, type Units, type DistanceUnit } from '@caltracker/shared';
import type { SettingsReads } from './settings';
import type { WorkoutReads } from './workout';

// What Sova's settings cards read in the browser, with the coach's own sign-in: one client's calories, lowest calories,
// week plans, temporary goals, workout days and running meal plan; who may swap workouts; the coach's own units. For the card only, never for the model. The database
// refuses a client who switched the assistant off.

type SwapRow = { names: string[]; already: number; ai_off: number; mark: string };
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
    async swaps(clientId) {
      const { data, error } = await supabase.rpc('assistant_client_swaps', { p_workspace: workspaceId, p_client: clientId }, { get: true });
      if (error || !data) throw new Error('settings');
      return (data as { on: boolean }).on;
    },
    async swapAll() {
      const { data, error } = await supabase.rpc('assistant_swaps_overview', { p_workspace: workspaceId }, { get: true });
      if (error || !data) throw new Error('settings');
      const r = data as unknown as SwapRow;
      return { names: r.names, already: r.already, aiOff: r.ai_off, mark: r.mark };
    },
    async units() {
      const { data, error } = await supabase.rpc('assistant_my_units', { p_workspace: workspaceId }, { get: true });
      if (error || !data) throw new Error('settings');
      return data as { weight: Units; distance: DistanceUnit | null };
    },
  };
}
