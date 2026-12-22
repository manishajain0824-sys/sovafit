'use server';

import { revalidatePath } from 'next/cache';
import { IsoDateSchema, WEEK_PATTERNS, type DayMacros, type Database, type IsoDate, type WeekPlan } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { daysPayload } from '@/lib/week-plan-editor';

// N3: save the client's weekly pattern (migration 20261213100000). The workspace is always requireCoach()'s. The
// database re-checks the floor (max(1,200, the coach's minimum)), the bounds and who may write; the client never can.

type PlanJson = Database['public']['Functions']['save_nutrition_week_plan']['Args']['p_plan'];
type DaysJson = Database['public']['Functions']['save_nutrition_week_plan_days']['Args']['p_days'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveWeekPlanInput = {
  clientId: string;
  /** The day the plan starts: today in the client's time zone. Days before it keep the plan they had. */
  effectiveFrom: IsoDate;
  plan: WeekPlan;
  hintsOn: boolean;
  positiveOn: boolean;
  note: string;
};
export type SaveWeekPlanOutcome = { ok: true; id: string } | ActionFailure;

export async function saveWeekPlan(input: SaveWeekPlanInput): Promise<SaveWeekPlanOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveWeekPlan';
  const ok =
    typeof input === 'object' && input !== null && typeof input.clientId === 'string' && UUID.test(input.clientId) &&
    IsoDateSchema.safeParse(input.effectiveFrom).success &&
    typeof input.plan === 'object' && input.plan !== null && WEEK_PATTERNS.includes(input.plan.pattern) &&
    typeof input.hintsOn === 'boolean' && typeof input.positiveOn === 'boolean' &&
    typeof input.note === 'string' && input.note.length <= 280;
  if (!ok) return fail('week_plan_invalid', where);
  // E5: the mode and the picked dates travel as their own RPC params (the database checks them); p_plan stays the grams.
  const zig = input.plan.pattern === 'zigzag' ? input.plan : null;
  const highDaysFrom = zig?.highDaysFrom ?? 'weekdays';
  const manualHighDates = highDaysFrom === 'manual' ? [...(zig?.manualHighDates ?? [])] : [];
  if (!['weekdays', 'scheduled', 'manual'].includes(highDaysFrom) || manualHighDates.length > 24 || !manualHighDates.every((d) => IsoDateSchema.safeParse(d).success)) return fail('week_plan_invalid', where);
  const planJson: Record<string, unknown> = { ...(zig ?? input.plan) };
  delete planJson.highDaysFrom;
  delete planJson.manualHighDates;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('save_nutrition_week_plan', {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId,
    p_effective_from: input.effectiveFrom,
    p_plan: planJson as unknown as PlanJson,
    p_high_days_from: highDaysFrom,
    p_manual_high_dates: manualHighDates,
    p_hints_on: input.hintsOn,
    p_positive_on: input.positiveOn,
    p_note: input.note.trim(),
  });
  if (error || !data) {
    const code =
      error?.hint === 'below_floor' || error?.hint === 'macro_below_zero' ? 'week_plan_below_floor'
      : error?.hint === 'no_base_goal' ? 'week_plan_no_goal'
      : error?.code === '42501' ? 'targets_client_removed'
      : error?.code === '22023' ? 'week_plan_invalid'
      : 'week_plan_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
  return { ok: true, id: data };
}

// The per-day plan (migration 20261222500000): seven typed days, the week total fixed. Written only through
// save_nutrition_week_plan_days; the database re-checks the floor, the macros and the total.
export type SaveWeekDaysInput = {
  clientId: string;
  effectiveFrom: IsoDate;
  days: readonly DayMacros[];
  hintsOn: boolean;
  positiveOn: boolean;
  note: string;
};

export async function saveWeekPlanDays(input: SaveWeekDaysInput): Promise<SaveWeekPlanOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveWeekPlanDays';
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const ok =
    typeof input === 'object' && input !== null && typeof input.clientId === 'string' && UUID.test(input.clientId) &&
    IsoDateSchema.safeParse(input.effectiveFrom).success &&
    Array.isArray(input.days) && input.days.length === 7 && (input.days as readonly Partial<DayMacros>[]).every((d) => d && num(d.calories) && num(d.protein) && num(d.carbs) && num(d.fat)) &&
    typeof input.hintsOn === 'boolean' && typeof input.positiveOn === 'boolean' &&
    typeof input.note === 'string' && input.note.length <= 280;
  if (!ok) return fail('week_plan_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('save_nutrition_week_plan_days', {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId,
    p_effective_from: input.effectiveFrom,
    p_days: daysPayload(input.days) as unknown as DaysJson,
    p_hints_on: input.hintsOn,
    p_positive_on: input.positiveOn,
    p_note: input.note.trim(),
  });
  if (error || !data) {
    const code =
      error?.hint === 'below_floor' || error?.hint === 'macro_below_zero' || error?.hint === 'week_total_changed' ? 'week_plan_below_floor'
      : error?.hint === 'no_base_goal' ? 'week_plan_no_goal'
      : error?.code === '42501' ? 'targets_client_removed'
      : error?.code === '22023' ? 'week_plan_invalid'
      : 'week_plan_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
  return { ok: true, id: data };
}
